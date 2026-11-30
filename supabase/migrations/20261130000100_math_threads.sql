create table public.math_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  updated_at timestamptz not null default now(),
  revision int not null default 0
);

create index math_threads_owner_updated on public.math_threads (user_id, updated_at desc, id desc);

-- One row represents a complete user question and assistant response.
create table public.math_turns (
  thread_id uuid not null references public.math_threads(id) on delete cascade,
  position int not null,
  request_id text not null unique,
  question text not null,
  solution jsonb not null,
  primary key (thread_id, position)
);

alter table public.math_threads enable row level security;
alter table public.math_turns enable row level security;
revoke all on public.math_threads, public.math_turns from public, anon, authenticated, service_role;

create function public._math_thread_json(t public.math_threads) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'updatedAt', t.updated_at, 'revision', t.revision);
$$;

create function public._math_turn_json(t public.math_turns) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('position', t.position, 'requestId', t.request_id, 'question', t.question, 'solution', t.solution);
$$;

create function public.math_list_threads(p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := public._me();
begin
  return (
    select coalesce(jsonb_agg(t.entry order by t.updated_at desc, t.id desc), '[]'::jsonb)
    from (
      select public._math_thread_json(m) as entry, m.updated_at, m.id
      from public.math_threads m
      where m.user_id = v_user
      order by m.updated_at desc, m.id desc
      limit 25 offset greatest(p_offset, 0)
    ) t
  );
end;
$$;

create function public.math_get_thread(p_thread uuid, p_before int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := public._me();
  v_thread public.math_threads;
  v_turns jsonb;
begin
  select * into v_thread from public.math_threads where id = p_thread and user_id = v_user;
  if not found then return null; end if;

  select coalesce(jsonb_agg(t.entry order by t.position), '[]'::jsonb)
  into v_turns
  from (
    select public._math_turn_json(m) as entry, m.position
    from public.math_turns m
    where m.thread_id = p_thread and (p_before is null or m.position < p_before)
    order by m.position desc limit 12
  ) t;

  return jsonb_build_object('thread', public._math_thread_json(v_thread), 'turns', v_turns);
end;
$$;

create function public.math_thread_context(p_user uuid, p_thread uuid, p_request text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_thread public.math_threads;
  v_turn public.math_turns;
  v_context jsonb;
begin
  select m.* into v_turn from public.math_turns m join public.math_threads t on t.id = m.thread_id
  where m.request_id = p_request and t.user_id = p_user;
  if found then
    select * into v_thread from public.math_threads where id = v_turn.thread_id;
    return jsonb_build_object('saved', jsonb_build_object(
      'thread', public._math_thread_json(v_thread), 'turn', public._math_turn_json(v_turn)
    ));
  end if;

  if p_thread is null then return jsonb_build_object('revision', 0, 'context', '[]'::jsonb); end if;
  select * into v_thread from public.math_threads where id = p_thread and user_id = p_user;
  if not found then return null; end if;

  -- Retain the original problem and the most recent five exchanges.
  select coalesce(jsonb_agg(jsonb_build_object(
    'question', left(question, case when position = 1 or position = v_thread.revision then 4000 else 1600 end),
    'interpretation', left(solution ->> 'interpretation', 600),
    'answer', left(solution ->> 'answer', 1000),
    'answerLatex', left(solution ->> 'answerLatex', 650),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object(
                'title', left(step ->> 'title', 120), 'latex', left(step ->> 'latex', 240)
              ) order by n), '[]'::jsonb)
              from jsonb_array_elements(solution -> 'steps') with ordinality as s(step, n)
              where n <= 8)
  ) order by position), '[]'::jsonb)
  into v_context
  from public.math_turns
  where thread_id = p_thread and position <= v_thread.revision
    and (position = 1 or position > v_thread.revision - 5);

  return jsonb_build_object('revision', v_thread.revision, 'context', v_context);
end;
$$;

create function public.math_save_turn(p_user uuid, p_thread uuid, p_revision int, p_request text, p_question text, p_solution jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_thread public.math_threads;
  v_turn public.math_turns;
  v_saved jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_request, 0));
  select public.math_thread_context(p_user, null, p_request) -> 'saved' into v_saved;
  if v_saved is not null then return v_saved; end if;

  if p_thread is null and p_revision = 0 then
    insert into public.math_threads (user_id, title) values (p_user, left(regexp_replace(trim(p_question), '\s+', ' ', 'g'), 72))
    returning * into v_thread;
  else
    select * into v_thread from public.math_threads where id = p_thread and user_id = p_user for update;
    if not found then return null; end if;
    if v_thread.revision <> p_revision then return jsonb_build_object('conflict', true); end if;
  end if;

  insert into public.math_turns (thread_id, position, request_id, question, solution)
  values (v_thread.id, v_thread.revision + 1, p_request, p_question, p_solution)
  returning * into v_turn;
  update public.math_threads set revision = v_turn.position, updated_at = now() where id = v_thread.id
  returning * into v_thread;
  return jsonb_build_object('thread', public._math_thread_json(v_thread), 'turn', public._math_turn_json(v_turn));
end;
$$;

revoke all on function
  public._math_thread_json(public.math_threads), public._math_turn_json(public.math_turns),
  public.math_list_threads(int), public.math_get_thread(uuid, int), public.math_thread_context(uuid, uuid, text),
  public.math_save_turn(uuid, uuid, int, text, text, jsonb)
from public, anon, authenticated, service_role;
grant execute on function public.math_list_threads(int), public.math_get_thread(uuid, int) to authenticated;
grant execute on function public.math_thread_context(uuid, uuid, text), public.math_save_turn(uuid, uuid, int, text, text, jsonb) to service_role;
