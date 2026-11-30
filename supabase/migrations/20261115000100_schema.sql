-- QuizHive schema.
--
-- Every table is locked: row level security is on, no policies exist, and the anon/authenticated roles have no
-- table privileges. The app talks to the database ONLY through the functions in the next migration, which
-- check who is calling. That keeps answers, other people's bookings and payment details out of reach even
-- if someone uses the public API key directly.

-- ---------------------------------------------------------------- people
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

-- A profile is created automatically for every new sign-up (the app sends the name in the sign-up metadata).
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1), 'Player'), 60)
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- settings (edit in the Supabase table editor)
create table public.settings (
  id int primary key default 1 check (id = 1),
  -- tutor availability, in the tutor's local time (offset from UTC in minutes; 300 = Karachi)
  utc_offset_minutes int not null default 300,
  tutor_days int[] not null default '{1,2,3,4,5,6}',      -- 0 = Sunday ... 6 = Saturday
  start_hour numeric not null default 16,
  end_hour numeric not null default 22,
  min_lead_minutes int not null default 60,                -- book at least this far ahead
  hold_minutes int not null default 30,                    -- an unpaid booking holds its slot this long
  certificate_min_answered_percent int not null default 50, -- "completed" = answered at least this share of questions
  card_enabled boolean not null default false,             -- turn on once Creem is set up
  payment_instructions text not null default
    'Send the amount by JazzCash/Easypaisa to 03XX-XXXXXXX (QuizHive), then enter the transaction ID here. We confirm within a few hours.',
  support_email text not null default 'support@example.com',
  meeting_base_url text not null default 'https://meet.jit.si',
  cert_secret text not null default replace(gen_random_uuid()::text, '-', '')
);
insert into public.settings default values;

create table public.session_types (
  minutes int primary key check (minutes between 10 and 240),
  price_pkr int not null check (price_pkr >= 0),
  price_usd int not null check (price_usd >= 0),
  creem_product_id text,                                    -- paste the Creem product id here to allow card payments
  active boolean not null default true
);
insert into public.session_types (minutes, price_pkr, price_usd) values (30, 1000, 6), (60, 1800, 10);

-- ---------------------------------------------------------------- contests (free)
create table public.contests (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null default '',
  category text not null default 'General',
  start_at timestamptz not null,
  per_question_seconds int not null check (per_question_seconds between 5 and 120),
  status text not null default 'published' check (status in ('draft', 'published')),
  created_at timestamptz not null default now()
);

create table public.questions (
  id bigint generated always as identity primary key,
  contest_id bigint not null references public.contests (id) on delete cascade,
  position int not null,
  text text not null,
  options jsonb not null,
  correct_index int not null,
  explanation text not null default '',
  unique (contest_id, position)
);

create table public.participants (
  contest_id bigint not null references public.contests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (contest_id, user_id)
);
create index participants_user_idx on public.participants (user_id);

create table public.answers (
  contest_id bigint not null references public.contests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  question_id bigint not null references public.questions (id) on delete cascade,
  choice int not null,
  correct boolean not null,
  points int not null,
  answered_at timestamptz not null default now(),
  primary key (user_id, question_id)
);
create index answers_contest_idx on public.answers (contest_id, user_id);

-- screenshot / screen recording attempts reported by the app during a live question
create table public.security_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  contest_id bigint not null references public.contests (id) on delete cascade,
  kind text not null default 'screenshot',
  created_at timestamptz not null default now()
);
create index security_events_idx on public.security_events (contest_id, user_id);

-- ---------------------------------------------------------------- tutoring and payments
create table public.tutor_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  topic text not null,
  notes text not null default '',
  duration_min int not null references public.session_types (minutes),
  start_at timestamptz not null,
  status text not null default 'unpaid'
    check (status in ('unpaid', 'pending', 'confirmed', 'rejected', 'completed', 'cancelled')),
  meeting_link text not null default '',
  rating int check (rating between 1 and 5),
  review text not null default '',
  hold_until timestamptz not null,
  reminded boolean not null default false,
  created_at timestamptz not null default now()
);
create index tutor_sessions_start_idx on public.tutor_sessions (start_at);
create index tutor_sessions_user_idx on public.tutor_sessions (user_id);

create table public.orders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id bigint not null references public.tutor_sessions (id) on delete cascade,
  amount_pkr int not null,
  amount_usd int not null,
  method text not null check (method in ('manual', 'card')),
  status text not null check (status in ('awaiting', 'pending', 'paid', 'rejected')),
  payer_reference text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_status_idx on public.orders (status);
-- the same JazzCash/Easypaisa transaction id cannot pay for two bookings
create unique index orders_manual_reference_unique on public.orders (lower(payer_reference))
  where method = 'manual' and status in ('pending', 'paid');

-- emails waiting to be sent by the send-notifications Edge Function
create table public.outbox (
  id bigint generated always as identity primary key,
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  last_error text
);
create index outbox_unsent_idx on public.outbox (id) where sent_at is null;

-- ---------------------------------------------------------------- lock everything down
alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.session_types enable row level security;
alter table public.contests enable row level security;
alter table public.questions enable row level security;
alter table public.participants enable row level security;
alter table public.answers enable row level security;
alter table public.security_events enable row level security;
alter table public.tutor_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.outbox enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
