-- Update 1: contest lobby, Google Meet links with a join window, push notifications.
-- Safe to run on a project that already has the first two migrations.

-- ---------------------------------------------------------------- settings
alter table public.settings
  add column lobby_minutes int not null default 5 check (lobby_minutes between 0 and 30),   -- waiting room after the start time
  add column meeting_url text not null default '',                                         -- the tutor's Google Meet link
  add column join_early_minutes int not null default 10,                                   -- Join unlocks this long before a session
  add column join_late_minutes int not null default 15,                                    -- ...and stays open this long after it ends
  add column share_url text not null default '',                                           -- app link added to shared certificates
  add column daily_push_hour numeric not null default 18;                                  -- daily reminder, tutor local time
alter table public.settings drop column meeting_base_url;

alter table public.contests add column announced boolean not null default false;
update public.contests set announced = true;   -- do not announce contests that already exist

-- who is waiting in a contest lobby right now (the app pings every few seconds)
create table public.contest_presence (
  contest_id bigint not null references public.contests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (contest_id, user_id)
);

-- ---------------------------------------------------------------- push notifications
alter table public.profiles
  add column push_contests boolean not null default true,
  add column push_sessions boolean not null default true,
  add column push_daily boolean not null default true,
  add column push_news boolean not null default true;

create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null default '',
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);

create table public.push_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null,
  kind text not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  last_error text
);
create index push_outbox_unsent_idx on public.push_outbox (id) where sent_at is null;

-- one row per automatic notification already sent (stops repeats when the scheduler runs every minute)
create table public.push_events (
  key text primary key,
  created_at timestamptz not null default now()
);

create table public.broadcasts (
  id bigint generated always as identity primary key,
  title text not null,
  body text not null,
  audience text not null,
  contest_id bigint references public.contests (id) on delete set null,
  recipients int not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.contest_presence enable row level security;
alter table public.push_tokens enable row level security;
alter table public.push_outbox enable row level security;
alter table public.push_events enable row level security;
alter table public.broadcasts enable row level security;
revoke all on public.contest_presence, public.push_tokens, public.push_outbox, public.push_events, public.broadcasts from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- ---------------------------------------------------------------- helpers
create function public._fmt_local(p timestamptz) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select to_char((p at time zone 'UTC') + make_interval(mins => s.utc_offset_minutes), 'Dy DD Mon, HH12:MI AM')
  from public.settings s where s.id = 1
$$;

-- Queues one notification for each device of one user (respecting their notification settings).
create function public._push(p_user uuid, p_kind text, p_title text, p_body text, p_data jsonb default '{}')
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  insert into public.push_outbox (user_id, token, kind, title, body, data)
  select pt.user_id, pt.token, p_kind, p_title, p_body, p_data
  from public.push_tokens pt join public.profiles pr on pr.id = pt.user_id
  where pt.user_id = p_user and (case p_kind
    when 'contests' then pr.push_contests when 'sessions' then pr.push_sessions
    when 'daily' then pr.push_daily when 'news' then pr.push_news else true end);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------- contest timing with a lobby
-- upcoming -> (start time) lobby -> (start + lobby_minutes) live questions -> finished
create or replace function public._contest_timing(p_start timestamptz, p_per int, p_count int)
returns table (phase text, idx int, q_ends_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_lobby int; v_play timestamptz; v_end timestamptz; v_i int;
begin
  select lobby_minutes into v_lobby from public.settings where id = 1;
  v_play := p_start + make_interval(mins => coalesce(v_lobby, 0));
  v_end := v_play + make_interval(secs => (p_per * p_count)::float8);
  ends_at := v_end;
  if now() < p_start then
    phase := 'upcoming'; idx := null; q_ends_at := null;
  elsif now() < v_play then
    phase := 'lobby'; idx := null; q_ends_at := v_play;       -- here q_ends_at is the moment the first question opens
  elsif now() >= v_end then
    phase := 'finished'; idx := null; q_ends_at := null;
  else
    v_i := floor(extract(epoch from (now() - v_play)) / p_per)::int;
    phase := 'live'; idx := v_i;
    q_ends_at := v_play + make_interval(secs => (p_per * (v_i + 1))::float8);
  end if;
  return next;
end $$;

-- contest_state: adds the lobby (live counts) and the registered count before the start

create or replace function public.contest_state(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me();
  c public.contests; v_n int; t record; v_joined boolean; q public.questions; me record;
  res jsonb; v_mine int; v_review jsonb; v_parts int;
begin
  select * into c from public.contests where id = p_id and status = 'published';
  if not found then raise exception 'Contest not found'; end if;
  select count(*) into v_n from public.questions where contest_id = c.id;
  select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
  v_joined := exists (select 1 from public.participants where contest_id = c.id and user_id = v_uid);
  res := jsonb_build_object(
    'serverTime', public._ms(now()), 'contest', public._contest_summary(c, v_uid),
    'phase', t.phase, 'joined', v_joined, 'total', v_n);

  if t.phase = 'upcoming' then
    return res || jsonb_build_object('startsInMs', public._ms(c.start_at) - public._ms(now()),
      'lobbyMinutes', (select lobby_minutes from public.settings where id = 1),
      'registered', (select count(*) from public.participants where contest_id = c.id));
  end if;

  if t.phase = 'lobby' then
    return res || jsonb_build_object(
      'lobbyEndsAt', public._ms(t.q_ends_at),
      'registered', (select count(*) from public.participants where contest_id = c.id),
      'present', (select count(*) from public.contest_presence cp where cp.contest_id = c.id and cp.seen_at > now() - interval '25 seconds'));
  end if;

  if t.phase = 'live' then
    -- the correct answer is never sent while a question is open
    select * into q from public.questions where contest_id = c.id order by position limit 1 offset t.idx;
    select a.choice into v_mine from public.answers a where a.user_id = v_uid and a.question_id = q.id;
    return res || jsonb_build_object(
      'index', t.idx, 'questionEndsAt', public._ms(t.q_ends_at),
      'question', jsonb_build_object('id', q.id, 'text', q.text, 'options', q.options),
      'myChoice', v_mine, 'leaderboard', public._board_json(c.id, 5));
  end if;

  -- finished: full standings for everyone who is signed in, review only for people who played
  select count(*) into v_parts from public.participants where contest_id = c.id;
  select * into me from public._leaderboard(c.id) b where b.user_id = v_uid;
  if v_joined then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', qq.id, 'text', qq.text, 'options', qq.options, 'correctIndex', qq.correct_index,
      'explanation', qq.explanation, 'myChoice', a.choice, 'points', coalesce(a.points, 0)) order by qq.position), '[]'::jsonb)
    into v_review
    from public.questions qq
    left join public.answers a on a.question_id = qq.id and a.user_id = v_uid
    where qq.contest_id = c.id;
  else
    v_review := '[]'::jsonb;
  end if;
  return res || jsonb_build_object(
    'leaderboard', public._board_json(c.id, 200), 'participants', v_parts,
    'myRank', me.rank, 'myScore', me.score, 'myPercent', me.percent, 'completed', coalesce(me.completed, false),
    'review', v_review);
end $$;


-- Called every few seconds by a player who joined: marks them as present, returns the same data as contest_state.
create function public.contest_ping(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  insert into public.contest_presence (contest_id, user_id, seen_at)
  select p_id, v_uid, now()
  where exists (select 1 from public.participants where contest_id = p_id and user_id = v_uid)
  on conflict (contest_id, user_id) do update set seen_at = now();
  return public.contest_state(p_id);
end $$;

create or replace function public.home_summary() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); v_results jsonb; v_stats jsonb; v_active jsonb; v_next jsonb; v_name text;
begin
  select name into v_name from public.profiles where id = v_uid;
  v_results := public.my_results();
  select jsonb_build_object(
    'played', count(*),
    'completed', count(*) filter (where (r ->> 'completed')::boolean),
    'bestRank', min((r ->> 'rank')::int),
    'avgPercent', coalesce(round(avg((r ->> 'percent')::int))::int, 0),
    'totalPoints', coalesce(sum((r ->> 'score')::int), 0),
    'podiums', count(*) filter (where (r ->> 'rank')::int <= 3))
  into v_stats from jsonb_array_elements(v_results) r;

  -- live and upcoming contests, live first
  select coalesce(jsonb_agg(public._contest_summary(c, v_uid) order by (c.start_at <= now()) desc, c.start_at), '[]'::jsonb)
  into v_active
  from (
    select ct.* from public.contests ct
    where ct.status = 'published'
      and ct.start_at + make_interval(mins => (select lobby_minutes from public.settings where id = 1)) + make_interval(secs => (ct.per_question_seconds * (select count(*) from public.questions q where q.contest_id = ct.id))::float8) > now()
    order by (ct.start_at <= now()) desc, ct.start_at limit 6
  ) c;

  select public._session_json(s) into v_next
  from public.tutor_sessions s
  where s.user_id = v_uid and s.start_at + make_interval(mins => s.duration_min) > now()
    and (s.status in ('confirmed', 'pending') or (s.status = 'unpaid' and s.hold_until > now()))
  order by s.start_at limit 1;

  return jsonb_build_object(
    'name', v_name, 'stats', v_stats, 'active', v_active,
    'recent', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select x from jsonb_array_elements(v_results) x limit 3) y),
    'nextSession', v_next);
end $$;

create or replace function public.get_app_config() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.settings;
begin
  perform public._me();
  select * into s from public.settings where id = 1;
  return jsonb_build_object(
    'instructions', s.payment_instructions, 'cardEnabled', s.card_enabled, 'supportEmail', s.support_email,
    'minAnsweredPercent', s.certificate_min_answered_percent, 'shareUrl', s.share_url,
    'lobbyMinutes', s.lobby_minutes, 'joinEarlyMinutes', s.join_early_minutes,
    'sessionTypes', (select coalesce(jsonb_agg(jsonb_build_object(
        'minutes', st.minutes, 'pricePkr', st.price_pkr, 'priceUsd', st.price_usd,
        'cardReady', coalesce(st.creem_product_id, '') <> '') order by st.minutes), '[]'::jsonb)
      from public.session_types st where st.active));
end $$;


-- The meeting link is only released to the player while the Join window is open (default: 10 minutes before the
-- start until 15 minutes after the end). Admins see the real link through admin_sessions.
create or replace function public._session_json(t public.tutor_sessions) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.settings; v_open boolean;
begin
  select * into s from public.settings where id = 1;
  v_open := t.status = 'confirmed'
    and now() >= t.start_at - make_interval(mins => s.join_early_minutes)
    and now() <= t.start_at + make_interval(mins => t.duration_min + s.join_late_minutes);
  return jsonb_build_object(
    'id', t.id, 'topic', t.topic, 'notes', t.notes, 'durationMin', t.duration_min,
    'startAt', public._ms(t.start_at), 'status', t.status,
    'meetingLink', case when v_open then t.meeting_link else '' end,
    'hasLink', t.meeting_link <> '',
    'canJoin', v_open and t.meeting_link <> '',
    'joinOpensAt', public._ms(t.start_at - make_interval(mins => s.join_early_minutes)),
    'joinClosesAt', public._ms(t.start_at + make_interval(mins => t.duration_min + s.join_late_minutes)),
    'rating', t.rating, 'review', t.review, 'holdUntil', public._ms(t.hold_until), 'createdAt', public._ms(t.created_at));
end $$;

create or replace function public.admin_sessions() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return coalesce((
    select jsonb_agg(public._session_json(t) || jsonb_build_object(
      'meetingLink', t.meeting_link, 'userName', pr.name, 'userEmail', au.email,
      'paid', (select count(*) from public.orders o where o.session_id = t.id and o.status = 'paid')) order by t.start_at desc)
    from (select * from public.tutor_sessions order by start_at desc limit 300) t
    join public.profiles pr on pr.id = t.user_id join auth.users au on au.id = t.user_id), '[]'::jsonb);
end $$;

create or replace function public._mark_paid(p_order_id bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders; t public.tutor_sessions; s public.settings; v_name text; v_email text; v_link text;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status = 'paid' then return jsonb_build_object('ok', true, 'already', true); end if;
  update public.orders set status = 'paid', updated_at = now() where id = o.id;
  select * into t from public.tutor_sessions where id = o.session_id for update;
  if t.status not in ('unpaid', 'pending') then return jsonb_build_object('ok', true, 'note', 'booking was not waiting'); end if;
  select pr.name, au.email into v_name, v_email from public.profiles pr join auth.users au on au.id = pr.id where pr.id = o.user_id;

  -- a paid booking can clash with another one only if its hold lapsed before the payment landed
  if public._slot_taken(t.start_at, t.duration_min, t.id, true) then
    update public.tutor_sessions set status = 'pending' where id = t.id;
    perform public._notify_admins('Payment clash: booking #' || t.id,
      'Payment for booking #' || t.id || ' (' || v_email || ') arrived after its slot was taken by another booking at ' ||
      public._fmt_time(t.start_at) || '. Cancel one of them in Admin > Tutoring sessions and refund if needed.');
    return jsonb_build_object('ok', true, 'clash', true);
  end if;

  -- the tutor's Google Meet link from settings; an admin can set a different link for one booking
  select * into s from public.settings where id = 1;
  v_link := coalesce(nullif(t.meeting_link, ''), s.meeting_url, '');
  update public.tutor_sessions set status = 'confirmed', meeting_link = v_link where id = t.id;
  if v_link = '' then
    perform public._notify_admins('Add a meeting link for booking #' || t.id,
      'Booking #' || t.id || ' is confirmed for ' || public._fmt_time(t.start_at) ||
      ' but has no meeting link. Set your Google Meet link in the settings table (meeting_url) or in Admin > Tutoring sessions.');
  end if;
  perform public._push(o.user_id, 'payments', 'Session confirmed', 'Your session is booked for ' || public._fmt_local(t.start_at) || '. Join unlocks ' || s.join_early_minutes || ' minutes before.',
    jsonb_build_object('url', '/tutor'));
  perform public._notify(v_email, 'Your QuizHive tutoring session is confirmed',
    'Hi ' || v_name || E',\n\nYour ' || t.duration_min || ' minute session on "' || t.topic || '" is confirmed for ' || public._fmt_time(t.start_at) ||
    E'.\n\nOpen the Tutor tab in the app: the Join button unlocks ' || s.join_early_minutes || E' minutes before the start.\n\nQuizHive');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reject_order(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; s public.settings; v_name text; v_email text;
begin
  perform public._require_admin();
  select * into o from public.orders where id = p_id for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status <> 'pending' then raise exception 'Only payments waiting for review can be rejected'; end if;
  select * into s from public.settings where id = 1;
  update public.orders set status = 'rejected', updated_at = now() where id = o.id;
  update public.tutor_sessions set status = 'unpaid', hold_until = greatest(hold_until, now() + make_interval(mins => s.hold_minutes))
  where id = o.session_id and status = 'pending';
  select pr.name, au.email into v_name, v_email from public.profiles pr join auth.users au on au.id = pr.id where pr.id = o.user_id;
  perform public._push(o.user_id, 'payments', 'Payment not confirmed', 'We could not match your transaction ID. Open the app to try again.', jsonb_build_object('url', '/tutor'));
  perform public._notify(v_email, 'We could not confirm your QuizHive payment',
    'Hi ' || v_name || E',\n\nWe could not match transaction ID "' || o.payer_reference ||
    E'" to a payment. Open the app and try again with the correct transaction ID, or reply to this email if you think this is a mistake.\n\nQuizHive');
end $$;

create or replace function public.admin_set_session_status(p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tutor_sessions; v_name text; v_email text;
begin
  perform public._require_admin();
  if p_status not in ('completed', 'cancelled') then raise exception 'Invalid status'; end if;
  update public.tutor_sessions set status = p_status where id = p_id returning * into t;
  if not found then raise exception 'Booking not found'; end if;
  if p_status = 'cancelled' then
    select pr.name, au.email into v_name, v_email from public.profiles pr join auth.users au on au.id = pr.id where pr.id = t.user_id;
    perform public._push(t.user_id, 'payments', 'Session cancelled', 'Your session on "' || t.topic || '" was cancelled. Open the app to book a new time.', jsonb_build_object('url', '/tutor'));
    perform public._notify(v_email, 'Your QuizHive session was cancelled',
      'Hi ' || v_name || E',\n\nYour session on "' || t.topic ||
      E'" could not go ahead and was cancelled. If you paid, you will be refunded. Reply to this email or book a new time in the app.\n\nQuizHive');
  end if;
end $$;

create or replace function public.queue_session_reminders() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  with due as (
    update public.tutor_sessions t set reminded = true
    where t.status = 'confirmed' and not t.reminded and t.start_at > now() and t.start_at <= now() + interval '60 minutes'
    returning t.user_id, t.duration_min, t.topic, t.start_at
  )
  insert into public.outbox (to_email, subject, body)
  select au.email, 'Your QuizHive session starts soon',
         'Hi ' || pr.name || E',\n\nYour ' || due.duration_min || ' minute session on "' || due.topic || '" starts at ' ||
         public._fmt_time(due.start_at) || E'.\n\nOpen the Tutor tab in the app. The Join button unlocks shortly before the start.\n\nQuizHive'
  from due join auth.users au on au.id = due.user_id join public.profiles pr on pr.id = due.user_id
  where au.email is not null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;


-- ================================================================ notifications: player API
create function public.register_push_token(p_token text, p_platform text default '') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  if p_token !~ '^Expo(nent)?PushToken\[.+\]$' then raise exception 'Invalid push token'; end if;
  insert into public.push_tokens (token, user_id, platform, updated_at) values (p_token, v_uid, left(coalesce(p_platform, ''), 20), now())
  on conflict (token) do update set user_id = v_uid, platform = excluded.platform, updated_at = now();
end $$;

create function public.unregister_push_token(p_token text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  delete from public.push_tokens where token = p_token and user_id = v_uid;
end $$;

create function public.get_notification_prefs() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  return (select jsonb_build_object('contests', push_contests, 'sessions', push_sessions, 'daily', push_daily, 'news', push_news)
          from public.profiles where id = v_uid);
end $$;

create function public.set_notification_prefs(p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  update public.profiles set
    push_contests = coalesce((p ->> 'contests')::boolean, push_contests),
    push_sessions = coalesce((p ->> 'sessions')::boolean, push_sessions),
    push_daily = coalesce((p ->> 'daily')::boolean, push_daily),
    push_news = coalesce((p ->> 'news')::boolean, push_news)
  where id = v_uid;
end $$;

-- ================================================================ notifications: admin
create function public.admin_send_broadcast(p_title text, p_body text, p_audience text default 'all', p_contest bigint default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me(); v_devices int; v_id bigint; v_data jsonb := '{}';
begin
  perform public._require_admin();
  p_title := btrim(coalesce(p_title, '')); p_body := btrim(coalesce(p_body, ''));
  if p_title = '' or char_length(p_title) > 60 then raise exception 'Title must be 1 to 60 characters'; end if;
  if p_body = '' or char_length(p_body) > 178 then raise exception 'Message must be 1 to 178 characters'; end if;
  if p_audience not in ('all', 'contest', 'admins') then raise exception 'Unknown audience'; end if;
  if p_audience = 'contest' then
    if not exists (select 1 from public.contests where id = p_contest) then raise exception 'Pick a contest'; end if;
    v_data := jsonb_build_object('url', '/contest/' || p_contest);
  end if;
  insert into public.push_outbox (user_id, token, kind, title, body, data)
  select pt.user_id, pt.token, 'news', p_title, p_body, v_data
  from public.push_tokens pt join public.profiles pr on pr.id = pt.user_id
  where pr.push_news and (
    p_audience = 'all'
    or (p_audience = 'admins' and pr.role = 'admin')
    or (p_audience = 'contest' and exists (select 1 from public.participants pa where pa.contest_id = p_contest and pa.user_id = pt.user_id)));
  get diagnostics v_devices = row_count;
  insert into public.broadcasts (title, body, audience, contest_id, recipients, created_by)
  values (p_title, p_body, p_audience, case when p_audience = 'contest' then p_contest end, v_devices, v_uid) returning id into v_id;
  return jsonb_build_object('id', v_id, 'devices', v_devices);
end $$;

create function public.admin_broadcasts() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'body', b.body, 'audience', b.audience,
      'contestId', b.contest_id, 'devices', b.recipients, 'createdAt', public._ms(b.created_at)) order by b.id desc)
    from (select * from public.broadcasts order by id desc limit 30) b), '[]'::jsonb);
end $$;

-- ================================================================ notifications: scheduler (service role, run every minute)
create function public.queue_push_events() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.settings; c record; t record; x record; v_n int; v_key text; v_res jsonb := '{}'::jsonb;
  v_local timestamp; v_day text; v_msg text[]; v_title text; v_body text; v_next record;
begin
  select * into s from public.settings where id = 1;

  -- 1. a new contest was published
  for c in select * from public.contests where status = 'published' and not announced and start_at > now() loop
    update public.contests set announced = true where id = c.id;
    insert into public.push_outbox (user_id, token, kind, title, body, data)
    select pt.user_id, pt.token, 'contests', 'New contest: ' || c.title,
           'Free to join. Starts ' || public._fmt_local(c.start_at) || '. Tap to join.', jsonb_build_object('url', '/contest/' || c.id)
    from public.push_tokens pt join public.profiles pr on pr.id = pt.user_id where pr.push_contests;
    get diagnostics v_n = row_count;
    v_res := v_res || jsonb_build_object('announce-' || c.id, v_n);
  end loop;

  -- 2. contest reminders and results
  for c in select * from public.contests where status = 'published' and start_at > now() - interval '2 days' and start_at <= now() + interval '20 minutes' loop
    select count(*) into v_n from public.questions where contest_id = c.id;
    select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);

    -- 15 minutes before: everyone is invited, players who joined get a "you're in" reminder
    v_key := 'c15-' || c.id;
    if t.phase = 'upcoming' and c.start_at - now() <= interval '15 minutes' then
      insert into public.push_events (key) values (v_key) on conflict do nothing;
      if found then
        insert into public.push_outbox (user_id, token, kind, title, body, data)
        select pt.user_id, pt.token, 'contests',
               case when pa.user_id is not null then c.title || ' starts soon' else c.title || ' starts in 15 minutes' end,
               case when pa.user_id is not null then 'You are in. Open the app at ' || public._fmt_local(c.start_at) || ' to enter the lobby.'
                    else 'It is free. Join now before it starts.' end,
               jsonb_build_object('url', '/contest/' || c.id)
        from public.push_tokens pt join public.profiles pr on pr.id = pt.user_id
        left join public.participants pa on pa.contest_id = c.id and pa.user_id = pt.user_id
        where pr.push_contests;
        get diagnostics v_n = row_count;
        v_res := v_res || jsonb_build_object(v_key, v_n);
      end if;
    end if;

    -- lobby opens: players who joined
    v_key := 'c0-' || c.id;
    if t.phase = 'lobby' then
      insert into public.push_events (key) values (v_key) on conflict do nothing;
      if found then
        insert into public.push_outbox (user_id, token, kind, title, body, data)
        select pt.user_id, pt.token, 'contests', c.title || ' lobby is open',
               'Questions start in ' || s.lobby_minutes || ' minutes. Get ready and read the rules.', jsonb_build_object('url', '/contest/' || c.id)
        from public.push_tokens pt join public.profiles pr on pr.id = pt.user_id
        join public.participants pa on pa.contest_id = c.id and pa.user_id = pt.user_id
        where pr.push_contests;
        get diagnostics v_n = row_count;
        v_res := v_res || jsonb_build_object(v_key, v_n);
      end if;
    end if;
  end loop;

  for c in select * from public.contests where status = 'published' and start_at > now() - interval '2 days' and start_at <= now() loop
    select count(*) into v_n from public.questions where contest_id = c.id;
    select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
    v_key := 'cr-' || c.id;
    if t.phase = 'finished' and t.ends_at > now() - interval '1 day' then
      insert into public.push_events (key) values (v_key) on conflict do nothing;
      if found then
        insert into public.push_outbox (user_id, token, kind, title, body, data)
        select pt.user_id, pt.token, 'contests', 'Results are in: ' || c.title,
               case when b.completed then 'You finished #' || b.rank || ' with ' || b.percent || '%. Your certificates are ready.'
                    else 'You finished #' || b.rank || ' with ' || b.percent || '%. See the final leaderboard.' end,
               jsonb_build_object('url', '/contest/' || c.id)
        from public._leaderboard(c.id) b
        join public.push_tokens pt on pt.user_id = b.user_id
        join public.profiles pr on pr.id = b.user_id
        where pr.push_contests;
        get diagnostics v_n = row_count;
        v_res := v_res || jsonb_build_object(v_key, v_n);
      end if;
    end if;
  end loop;

  -- 3. tutoring session reminders: one hour before, and when Join unlocks
  for x in select * from public.tutor_sessions
           where status = 'confirmed' and start_at > now() - make_interval(mins => duration_min) and start_at <= now() + interval '61 minutes' loop
    v_key := 's60-' || x.id;
    if x.start_at - now() <= interval '60 minutes' and x.start_at > now() then
      insert into public.push_events (key) values (v_key) on conflict do nothing;
      if found then
        perform public._push(x.user_id, 'sessions', 'Session in 1 hour', 'Your "' || x.topic || '" session starts at ' || public._fmt_local(x.start_at) || '.', jsonb_build_object('url', '/tutor'));
        v_res := v_res || jsonb_build_object(v_key, 1);
      end if;
    end if;
    v_key := 's10-' || x.id;
    if x.start_at - now() <= make_interval(mins => s.join_early_minutes) then
      insert into public.push_events (key) values (v_key) on conflict do nothing;
      if found then
        perform public._push(x.user_id, 'sessions', 'Your session is about to start', 'Tap to open the Tutor tab and join the video call.', jsonb_build_object('url', '/tutor'));
        v_res := v_res || jsonb_build_object(v_key, 1);
      end if;
    end if;
  end loop;

  -- 4. one friendly daily nudge, shortly after the configured local hour
  v_local := (now() at time zone 'UTC') + make_interval(mins => s.utc_offset_minutes);
  if extract(hour from v_local) >= floor(s.daily_push_hour) and extract(hour from v_local) < floor(s.daily_push_hour) + 3 then
    v_day := to_char(v_local, 'YYYY-MM-DD');
    insert into public.push_events (key) values ('daily-' || v_day) on conflict do nothing;
    if found then
      select * into v_next from public.contests
      where status = 'published' and start_at > now() and start_at <= now() + interval '36 hours' order by start_at limit 1;
      v_msg := array[
        'Got 5 minutes? Join a free contest and see where you rank.',
        'Test yourself today. Every contest earns you a certificate you can share.',
        'Stuck on a concept? Book a 1-to-1 session with the tutor.',
        'Quick quiz time. Beat your best rank today.',
        'Learning is a habit. Come back and play a free contest.',
        'Climb the leaderboard. Check the latest contests now.',
        'Show off your knowledge: play, score, share your certificate.'];
      if v_next.id is not null then
        v_title := 'Contest coming up';
        v_body := v_next.title || ' starts ' || public._fmt_local(v_next.start_at) || '. Free to join.';
      else
        v_title := 'Time to play';
        v_body := v_msg[1 + (extract(doy from v_local)::int % array_length(v_msg, 1))];
      end if;
      insert into public.push_outbox (user_id, token, kind, title, body, data)
      select pt.user_id, pt.token, 'daily', v_title, v_body,
             case when v_next.id is not null then jsonb_build_object('url', '/contest/' || v_next.id) else jsonb_build_object('url', '/contests') end
      from public.push_tokens pt join public.profiles pr on pr.id = pt.user_id where pr.push_daily;
      get diagnostics v_n = row_count;
      v_res := v_res || jsonb_build_object('daily', v_n);
    end if;
  end if;

  return v_res;
end $$;

create function public.claim_push(p_limit int default 100) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  with c as (
    select id from public.push_outbox where sent_at is null and attempts < 3 order by id limit p_limit for update skip locked
  ), u as (
    update public.push_outbox o set attempts = o.attempts + 1 from c where o.id = c.id
    returning o.id, o.token, o.title, o.body, o.data
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'token', token, 'title', title, 'body', body, 'data', data) order by id), '[]'::jsonb)
  into v_out from u;
  return v_out;
end $$;

-- p_drop = true when Expo says the device no longer exists: forget its token
create function public.finish_push(p_id bigint, p_ok boolean, p_error text default null, p_drop boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.push_outbox set sent_at = case when p_ok or p_drop then now() end, last_error = case when p_ok then null else left(p_error, 300) end where id = p_id;
  if p_drop then delete from public.push_tokens where token = (select token from public.push_outbox where id = p_id); end if;
end $$;

-- ================================================================ who may call what (restated: new functions must be locked down too)
revoke execute on all functions in schema public from public, anon, authenticated;

-- signed-in players
grant execute on function
  public.list_contests(), public.contest_state(bigint), public.join_contest(bigint),
  public.submit_answer(bigint, bigint, int), public.report_screenshot(bigint), public.get_certificate(bigint),
  public.my_results(), public.home_summary(), public.update_my_name(text), public.get_my_profile(),
  public.delete_my_account(), public.get_app_config(), public.session_slots(int, int),
  public.book_session(text, text, int, bigint), public.my_sessions(), public.cancel_session(bigint),
  public.rate_session(bigint, int, text), public.submit_manual_payment(bigint, text),
  public.create_card_order(bigint), public.cancel_card_order(bigint),
  public.contest_ping(bigint), public.register_push_token(text, text), public.unregister_push_token(text),
  public.get_notification_prefs(), public.set_notification_prefs(jsonb)
  to authenticated;

-- admins (each function also checks the caller's role)
grant execute on function
  public.admin_stats(), public.admin_list_contests(), public.admin_get_contest(bigint),
  public.admin_save_contest(bigint, jsonb), public.admin_delete_contest(bigint), public.admin_orders(text),
  public.admin_approve_order(bigint), public.admin_reject_order(bigint), public.admin_sessions(),
  public.admin_set_session_link(bigint, text), public.admin_set_session_status(bigint, text),
  public.admin_send_broadcast(text, text, text, bigint), public.admin_broadcasts()
  to authenticated;

-- Edge Functions only (service role key, never shipped in the app)
grant execute on function
  public.mark_order_paid(bigint, text), public.claim_outbox(int), public.finish_outbox(bigint, boolean, text),
  public.queue_session_reminders(), public.queue_push_events(), public.claim_push(int),
  public.finish_push(bigint, boolean, text, boolean)
  to service_role;
