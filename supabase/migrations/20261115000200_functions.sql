-- QuizHive functions: the only way the app reads or writes data.
-- All are SECURITY DEFINER with a fixed search_path and check the caller themselves.
-- Names starting with an underscore are internal helpers and are not callable from the app.

-- ================================================================ helpers
create function public._me() returns uuid
language plpgsql stable as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '28000'; end if;
  return v_uid;
end $$;

create function public._is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;

create function public._require_admin() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public._is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
end $$;

create function public._ms(p timestamptz) returns bigint
language sql immutable as $$ select (extract(epoch from p) * 1000)::bigint $$;

create function public._notify(p_to text, p_subject text, p_body text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.outbox (to_email, subject, body) select p_to, p_subject, p_body where p_to is not null
$$;

create function public._notify_admins(p_subject text, p_body text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.outbox (to_email, subject, body)
  select au.email, p_subject, p_body
  from public.profiles p join auth.users au on au.id = p.id
  where p.role = 'admin' and au.email is not null
$$;

create function public._fmt_time(p timestamptz) returns text
language sql immutable as $$ select to_char(p at time zone 'UTC', 'Dy DD Mon YYYY HH24:MI') || ' UTC' $$;

-- ================================================================ contest timing and scoring
-- Contests run on server time: question k is open from start + k*per to start + (k+1)*per.
create function public._contest_timing(p_start timestamptz, p_per int, p_count int)
returns table (phase text, idx int, q_ends_at timestamptz, ends_at timestamptz)
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_end timestamptz := p_start + make_interval(secs => (p_per * p_count)::float8);
  v_i int;
begin
  ends_at := v_end;
  if now() < p_start then
    phase := 'upcoming'; idx := null; q_ends_at := null;
  elsif now() >= v_end then
    phase := 'finished'; idx := null; q_ends_at := null;
  else
    v_i := floor(extract(epoch from (now() - p_start)) / p_per)::int;
    phase := 'live'; idx := v_i;
    q_ends_at := p_start + make_interval(secs => (p_per * (v_i + 1))::float8);
  end if;
  return next;
end $$;

-- Standings of one contest. Equal scores share a rank. "completed" decides who gets a certificate.
create function public._leaderboard(p_contest bigint)
returns table (rank int, user_id uuid, name text, score int, correct int, answered int, percent int, completed boolean, flags int)
language sql stable security definer set search_path = public, pg_temp as $$
  with n as (select count(*)::int total from public.questions where contest_id = p_contest),
       s as (select certificate_min_answered_percent pct from public.settings where id = 1),
       agg as (
         select p.user_id, pr.name,
                coalesce(sum(a.points), 0)::int score,
                coalesce(sum(a.correct::int), 0)::int correct,
                count(a.question_id)::int answered
         from public.participants p
         join public.profiles pr on pr.id = p.user_id
         left join public.answers a on a.user_id = p.user_id and a.contest_id = p.contest_id
         where p.contest_id = p_contest
         group by p.user_id, pr.name
       )
  select (rank() over (order by agg.score desc, agg.correct desc))::int,
         agg.user_id, agg.name, agg.score, agg.correct, agg.answered,
         round(agg.correct * 100.0 / greatest(n.total, 1))::int,
         (n.total > 0 and agg.answered >= ceil(n.total * s.pct / 100.0)),
         (select count(*)::int from public.security_events e where e.user_id = agg.user_id and e.contest_id = p_contest)
  from agg, n, s
  order by 1, agg.name
$$;

create function public._board_json(p_contest bigint, p_limit int) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'rank', b.rank, 'userId', b.user_id, 'name', b.name, 'score', b.score,
    'correct', b.correct, 'answered', b.answered, 'percent', b.percent) order by b.rank, b.name), '[]'::jsonb)
  from (select * from public._leaderboard(p_contest) limit p_limit) b
$$;

create function public._contest_summary(c public.contests, p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_n int; v_players int; t record; v_joined boolean; me record; res jsonb;
begin
  select count(*) into v_n from public.questions where contest_id = c.id;
  select count(*) into v_players from public.participants where contest_id = c.id;
  select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
  v_joined := exists (select 1 from public.participants where contest_id = c.id and user_id = p_uid);
  res := jsonb_build_object(
    'id', c.id, 'title', c.title, 'description', c.description, 'category', c.category,
    'startAt', public._ms(c.start_at), 'perQuestionSeconds', c.per_question_seconds,
    'questionCount', v_n, 'players', v_players, 'joined', v_joined,
    'phase', t.phase, 'endsAt', public._ms(t.ends_at), 'status', c.status);
  if t.phase = 'finished' and v_joined then
    select * into me from public._leaderboard(c.id) b where b.user_id = p_uid;
    res := res || jsonb_build_object('myRank', me.rank, 'myScore', me.score, 'myPercent', me.percent, 'completed', me.completed);
  end if;
  return res;
end $$;

-- ================================================================ contests: player API
create function public.list_contests() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(public._contest_summary(c, v_uid) order by c.start_at desc)
    from public.contests c where c.status = 'published'), '[]'::jsonb);
end $$;

create function public.contest_state(p_id bigint) returns jsonb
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
    return res || jsonb_build_object('startsInMs', public._ms(c.start_at) - public._ms(now()));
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

create function public.join_contest(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me(); c public.contests; v_n int; t record;
begin
  select * into c from public.contests where id = p_id and status = 'published';
  if not found then raise exception 'Contest not found'; end if;
  select count(*) into v_n from public.questions where contest_id = c.id;
  select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
  if t.phase = 'finished' then raise exception 'This contest has finished'; end if;
  insert into public.participants (contest_id, user_id) values (c.id, v_uid) on conflict do nothing;
  return public._contest_summary(c, v_uid);
end $$;

-- 100 points for a correct answer plus up to 100 for speed.
create function public.submit_answer(p_contest bigint, p_question bigint, p_choice int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); c public.contests; v_n int; t record; q public.questions;
  v_remaining numeric; v_correct boolean; v_points int;
begin
  select * into c from public.contests where id = p_contest and status = 'published';
  if not found then raise exception 'Contest not found'; end if;
  if not exists (select 1 from public.participants where contest_id = c.id and user_id = v_uid) then
    raise exception 'Join the contest first';
  end if;
  select count(*) into v_n from public.questions where contest_id = c.id;
  select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
  if t.phase <> 'live' then raise exception 'No question is live'; end if;
  select * into q from public.questions where contest_id = c.id order by position limit 1 offset t.idx;
  if q.id <> p_question then raise exception 'That question has closed'; end if;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(q.options) then
    raise exception 'Invalid choice';
  end if;
  v_correct := (p_choice = q.correct_index);
  v_remaining := greatest(0, extract(epoch from (t.q_ends_at - now())));
  v_points := case when v_correct then 100 + round(least(1, v_remaining / c.per_question_seconds) * 100)::int else 0 end;
  begin
    insert into public.answers (contest_id, user_id, question_id, choice, correct, points)
    values (c.id, v_uid, q.id, p_choice, v_correct, v_points);
  exception when unique_violation then
    raise exception 'Already answered';
  end;
  return jsonb_build_object('locked', true);
end $$;

-- The app calls this when it sees a screenshot or screen recording during a live question.
create function public.report_screenshot(p_contest bigint) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me(); v_count int;
begin
  if not exists (select 1 from public.participants where contest_id = p_contest and user_id = v_uid) then return 0; end if;
  insert into public.security_events (user_id, contest_id) values (v_uid, p_contest);
  select count(*) into v_count from public.security_events where user_id = v_uid and contest_id = p_contest;
  return v_count;
end $$;

-- Certificates are for people who completed the contest. Rank and percentage are frozen once it has ended.
create function public.get_certificate(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); c public.contests; v_n int; t record; me record;
  v_parts int; v_cert text;
begin
  select * into c from public.contests where id = p_id and status = 'published';
  if not found then raise exception 'Contest not found'; end if;
  select count(*) into v_n from public.questions where contest_id = c.id;
  select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
  if t.phase <> 'finished' then raise exception 'Certificates are available after the contest ends'; end if;
  select * into me from public._leaderboard(c.id) b where b.user_id = v_uid;
  if not found then raise exception 'You did not take part in this contest'; end if;
  if not me.completed then raise exception 'Certificates are given to players who completed the contest'; end if;
  select count(*) into v_parts from public.participants where contest_id = c.id;
  select upper(substr(md5(c.id::text || ':' || v_uid::text || ':' || s.cert_secret), 1, 12)) into v_cert from public.settings s where s.id = 1;
  return jsonb_build_object(
    'certNo', 'QH-' || substr(v_cert, 1, 4) || '-' || substr(v_cert, 5, 4) || '-' || substr(v_cert, 9, 4),
    'name', (select pr.name from public.profiles pr where pr.id = v_uid),
    'contestId', c.id, 'contestTitle', c.title, 'category', c.category, 'date', public._ms(t.ends_at),
    'rank', me.rank, 'participants', v_parts, 'correct', me.correct, 'total', v_n,
    'percent', me.percent, 'points', me.score,
    'topPercent', greatest(1, ceil(me.rank * 100.0 / v_parts))::int);
end $$;

-- Finished contests the caller took part in (newest first): feeds Home, Profile and the certificates list.
create function public.my_results() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); c public.contests; v_n int; t record; me record; v_parts int; v_out jsonb := '[]'::jsonb;
begin
  for c in
    select ct.* from public.contests ct
    join public.participants p on p.contest_id = ct.id and p.user_id = v_uid
    where ct.status = 'published' order by ct.start_at desc
  loop
    select count(*) into v_n from public.questions where contest_id = c.id;
    select * into t from public._contest_timing(c.start_at, c.per_question_seconds, v_n);
    continue when t.phase <> 'finished';
    select * into me from public._leaderboard(c.id) b where b.user_id = v_uid;
    select count(*) into v_parts from public.participants where contest_id = c.id;
    v_out := v_out || jsonb_build_object(
      'contestId', c.id, 'title', c.title, 'category', c.category, 'endedAt', public._ms(t.ends_at),
      'rank', me.rank, 'participants', v_parts, 'score', me.score, 'percent', me.percent, 'completed', me.completed);
  end loop;
  return v_out;
end $$;

create function public._session_json(t public.tutor_sessions) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', t.id, 'topic', t.topic, 'notes', t.notes, 'durationMin', t.duration_min,
    'startAt', public._ms(t.start_at), 'status', t.status, 'meetingLink', t.meeting_link,
    'rating', t.rating, 'review', t.review, 'holdUntil', public._ms(t.hold_until), 'createdAt', public._ms(t.created_at))
$$;

-- Everything the Home screen needs in one call.
create function public.home_summary() returns jsonb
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
      and ct.start_at + make_interval(secs => (ct.per_question_seconds * (select count(*) from public.questions q where q.contest_id = ct.id))::float8) > now()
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

-- ================================================================ profile
create function public.update_my_name(p_name text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  if p_name is null or char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 60 then
    raise exception 'Enter your name (2 to 60 characters)';
  end if;
  update public.profiles set name = btrim(p_name) where id = v_uid;
end $$;

create function public.get_my_profile() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  return (select jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'email', au.email)
          from public.profiles p join auth.users au on au.id = p.id where p.id = v_uid);
end $$;

-- Permanently removes the account and everything tied to it (contest history, bookings, payments).
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me();
begin
  delete from auth.users where id = v_uid;
end $$;

-- ================================================================ tutoring
create function public.get_app_config() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.settings;
begin
  perform public._me();
  select * into s from public.settings where id = 1;
  return jsonb_build_object(
    'instructions', s.payment_instructions, 'cardEnabled', s.card_enabled, 'supportEmail', s.support_email,
    'minAnsweredPercent', s.certificate_min_answered_percent,
    'sessionTypes', (select coalesce(jsonb_agg(jsonb_build_object(
        'minutes', st.minutes, 'pricePkr', st.price_pkr, 'priceUsd', st.price_usd,
        'cardReady', coalesce(st.creem_product_id, '') <> '') order by st.minutes), '[]'::jsonb)
      from public.session_types st where st.active));
end $$;

create function public._slot_valid(p_start timestamptz, p_minutes int) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.settings; v_local timestamp; v_h numeric;
begin
  select * into s from public.settings where id = 1;
  v_local := (p_start at time zone 'UTC') + make_interval(mins => s.utc_offset_minutes);
  v_h := extract(hour from v_local) + extract(minute from v_local) / 60.0;
  return extract(second from v_local) = 0
     and (extract(minute from v_local)::int % 30) = 0
     and extract(dow from v_local)::int = any (s.tutor_days)
     and v_h >= s.start_hour and v_h + p_minutes / 60.0 <= s.end_hour;
end $$;

-- A slot is taken by confirmed/pending bookings and by unpaid ones still inside their hold.
create function public._slot_taken(p_start timestamptz, p_minutes int, p_exclude bigint default 0, p_committed_only boolean default false)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tutor_sessions t
    where t.id <> p_exclude
      and t.status in ('unpaid', 'pending', 'confirmed')
      and (t.status <> 'unpaid' or (not p_committed_only and t.hold_until > now()))
      and t.start_at < p_start + make_interval(mins => p_minutes)
      and t.start_at + make_interval(mins => t.duration_min) > p_start)
$$;

-- Free start times (epoch ms) for the next few days.
create function public.session_slots(p_minutes int, p_days int default 7) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.settings; v_off interval; v_mid timestamptz; d int; h numeric; v_st timestamptz; v_out jsonb := '[]'::jsonb;
begin
  perform public._me();
  if not exists (select 1 from public.session_types where minutes = p_minutes and active) then
    raise exception 'Pick a session length';
  end if;
  select * into s from public.settings where id = 1;
  v_off := make_interval(mins => s.utc_offset_minutes);
  v_mid := (date_trunc('day', (now() at time zone 'UTC') + v_off) - v_off) at time zone 'UTC';
  for d in 0 .. least(greatest(p_days, 1), 14) - 1 loop
    h := s.start_hour;
    while h + p_minutes / 60.0 <= s.end_hour loop
      v_st := v_mid + make_interval(days => d) + make_interval(secs => (h * 3600)::float8);
      if v_st >= now() + make_interval(mins => s.min_lead_minutes)
         and extract(dow from ((v_st at time zone 'UTC') + v_off))::int = any (s.tutor_days)
         and not public._slot_taken(v_st, p_minutes) then
        v_out := v_out || to_jsonb(public._ms(v_st));
      end if;
      h := h + 0.5;
    end loop;
  end loop;
  return v_out;
end $$;

create function public.book_session(p_topic text, p_notes text, p_minutes int, p_start_ms bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); s public.settings; v_start timestamptz := to_timestamp(p_start_ms / 1000.0);
  v_row public.tutor_sessions;
begin
  if p_topic is null or char_length(btrim(p_topic)) < 3 then raise exception 'Tell the tutor what you need help with'; end if;
  if not exists (select 1 from public.session_types where minutes = p_minutes and active) then raise exception 'Pick a session length'; end if;
  select * into s from public.settings where id = 1;
  if v_start < now() + make_interval(mins => s.min_lead_minutes) then
    raise exception 'Book at least % minutes ahead', s.min_lead_minutes;
  end if;
  if not public._slot_valid(v_start, p_minutes) then raise exception 'That time is outside the tutor''s hours'; end if;
  perform pg_advisory_xact_lock(7001);
  if public._slot_taken(v_start, p_minutes) then raise exception 'That slot was just taken, pick another'; end if;
  insert into public.tutor_sessions (user_id, topic, notes, duration_min, start_at, hold_until)
  values (v_uid, left(btrim(p_topic), 200), left(btrim(coalesce(p_notes, '')), 2000), p_minutes, v_start,
          now() + make_interval(mins => s.hold_minutes))
  returning * into v_row;
  return public._session_json(v_row);
end $$;

create function public.my_sessions() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public._session_json(t) order by t.start_at desc), '[]'::jsonb)
  from public.tutor_sessions t where t.user_id = public._me()
$$;

create function public.cancel_session(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me(); t public.tutor_sessions;
begin
  select * into t from public.tutor_sessions where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'Booking not found'; end if;
  if t.status <> 'unpaid' then raise exception 'Only unpaid bookings can be cancelled here. Message the tutor for paid ones.'; end if;
  update public.tutor_sessions set status = 'cancelled' where id = t.id;
end $$;

create function public.rate_session(p_id bigint, p_rating int, p_review text default '') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public._me(); t public.tutor_sessions;
begin
  select * into t from public.tutor_sessions where id = p_id and user_id = v_uid;
  if not found then raise exception 'Booking not found'; end if;
  if t.status <> 'completed' then raise exception 'You can rate after the session is completed'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Rating is 1 to 5'; end if;
  update public.tutor_sessions set rating = p_rating, review = left(coalesce(p_review, ''), 1000) where id = t.id;
end $$;

-- ================================================================ payments
-- Manual: the player sends money and enters the transaction id; an admin approves it.
create function public.submit_manual_payment(p_session_id bigint, p_reference text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); t public.tutor_sessions; ty public.session_types; o public.orders;
  v_ref text := btrim(coalesce(p_reference, '')); v_name text; v_email text;
begin
  select * into t from public.tutor_sessions where id = p_session_id and user_id = v_uid for update;
  if not found then raise exception 'Booking not found'; end if;
  if t.status <> 'unpaid' then raise exception 'This booking is not awaiting payment'; end if;
  if char_length(v_ref) < 4 then raise exception 'Enter the transaction ID from your payment'; end if;
  if public._slot_taken(t.start_at, t.duration_min, t.id) then
    raise exception 'That slot was taken while you were paying. Please book a new time.';
  end if;
  select * into ty from public.session_types where minutes = t.duration_min;
  begin
    insert into public.orders (user_id, session_id, amount_pkr, amount_usd, method, status, payer_reference)
    values (v_uid, t.id, ty.price_pkr, ty.price_usd, 'manual', 'pending', v_ref) returning * into o;
  exception when unique_violation then
    raise exception 'That transaction ID has already been used';
  end;
  update public.tutor_sessions set status = 'pending' where id = t.id;
  select pr.name, au.email into v_name, v_email from public.profiles pr join auth.users au on au.id = pr.id where pr.id = v_uid;
  perform public._notify_admins('New QuizHive payment to review',
    v_name || ' (' || v_email || ') paid PKR ' || ty.price_pkr || ' for a ' || t.duration_min || ' minute session.' || E'\nTransaction ID: ' || v_ref ||
    E'\n\nApprove or reject it in the app: Profile > Admin panel > Payments.');
  return jsonb_build_object('orderId', o.id, 'status', 'pending');
end $$;

-- Card: called by the creem-checkout Edge Function with the player's own login.
create function public.create_card_order(p_session_id bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public._me(); t public.tutor_sessions; ty public.session_types; s public.settings; o public.orders;
begin
  select * into s from public.settings where id = 1;
  if not s.card_enabled then raise exception 'Card payments are not set up yet'; end if;
  select * into t from public.tutor_sessions where id = p_session_id and user_id = v_uid for update;
  if not found then raise exception 'Booking not found'; end if;
  if t.status <> 'unpaid' then raise exception 'This booking is not awaiting payment'; end if;
  select * into ty from public.session_types where minutes = t.duration_min;
  if coalesce(ty.creem_product_id, '') = '' then raise exception 'Card payments are not set up for this session length yet'; end if;
  if public._slot_taken(t.start_at, t.duration_min, t.id) then
    raise exception 'That slot was taken while you were paying. Please book a new time.';
  end if;
  insert into public.orders (user_id, session_id, amount_pkr, amount_usd, method, status)
  values (v_uid, t.id, ty.price_pkr, ty.price_usd, 'card', 'awaiting') returning * into o;
  update public.tutor_sessions set hold_until = now() + make_interval(mins => s.hold_minutes) where id = t.id;
  return jsonb_build_object('orderId', o.id, 'productId', ty.creem_product_id, 'usd', ty.price_usd,
                            'sessionId', t.id, 'email', (select au.email from auth.users au where au.id = v_uid));
end $$;

create function public.cancel_card_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.orders set status = 'rejected', updated_at = now()
  where id = p_order_id and user_id = public._me() and method = 'card' and status = 'awaiting';
end $$;

-- Marks an order paid and confirms the booking. Internal: used by admin approval and the Creem webhook.
create function public._mark_paid(p_order_id bigint) returns jsonb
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

  -- a free Jitsi room with a random name: no account or API key needed
  select * into s from public.settings where id = 1;
  v_link := coalesce(nullif(t.meeting_link, ''), s.meeting_base_url || '/QuizHive-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  update public.tutor_sessions set status = 'confirmed', meeting_link = v_link where id = t.id;
  perform public._notify(v_email, 'Your QuizHive tutoring session is confirmed',
    'Hi ' || v_name || E',\n\nYour ' || t.duration_min || ' minute session on "' || t.topic || '" is confirmed for ' || public._fmt_time(t.start_at) ||
    E'.\n\nJoin here when it is time: ' || v_link || E'\n\nYou can also open it from the Tutor tab in the app.\n\nQuizHive');
  return jsonb_build_object('ok', true);
end $$;

-- Called by the creem-webhook Edge Function (service role only). Ignores anything that does not match the order.
create function public.mark_order_paid(p_order_id bigint, p_product_id text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; v_expected text;
begin
  select * into o from public.orders where id = p_order_id and method = 'card';
  if not found then return jsonb_build_object('ok', false, 'ignored', 'unknown order'); end if;
  select st.creem_product_id into v_expected
  from public.tutor_sessions t join public.session_types st on st.minutes = t.duration_min where t.id = o.session_id;
  if coalesce(v_expected, '') <> '' and p_product_id is not null and p_product_id <> v_expected then
    return jsonb_build_object('ok', false, 'ignored', 'product mismatch');
  end if;
  return public._mark_paid(o.id);
end $$;

-- ================================================================ emails (outbox) and reminders
create function public.claim_outbox(p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  with c as (
    select id from public.outbox where sent_at is null and attempts < 5 order by id limit p_limit for update skip locked
  ), u as (
    update public.outbox o set attempts = o.attempts + 1 from c where o.id = c.id
    returning o.id, o.to_email, o.subject, o.body
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_email, 'subject', subject, 'body', body) order by id), '[]'::jsonb)
  into v_out from u;
  return v_out;
end $$;

create function public.finish_outbox(p_id bigint, p_ok boolean, p_error text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.outbox set sent_at = case when p_ok then now() end, last_error = case when p_ok then null else left(p_error, 300) end
  where id = p_id
$$;

-- Queues one reminder email for each confirmed session starting within the hour.
create function public.queue_session_reminders() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  with due as (
    update public.tutor_sessions t set reminded = true
    where t.status = 'confirmed' and not t.reminded and t.start_at > now() and t.start_at <= now() + interval '60 minutes'
    returning t.user_id, t.duration_min, t.topic, t.start_at, t.meeting_link
  )
  insert into public.outbox (to_email, subject, body)
  select au.email, 'Your QuizHive session starts soon',
         'Hi ' || pr.name || E',\n\nYour ' || due.duration_min || ' minute session on "' || due.topic || '" starts at ' ||
         public._fmt_time(due.start_at) || E'.\n\nJoin here: ' || due.meeting_link || E'\n\nQuizHive'
  from due join auth.users au on au.id = due.user_id join public.profiles pr on pr.id = due.user_id
  where au.email is not null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ================================================================ admin
create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'contests', (select count(*) from public.contests),
    'participations', (select count(*) from public.participants),
    'pendingPayments', (select count(*) from public.orders where status = 'pending'),
    'upcomingSessions', (select count(*) from public.tutor_sessions where status = 'confirmed' and start_at > now()),
    'revenuePkr', (select coalesce(sum(amount_pkr), 0) from public.orders where status = 'paid' and method = 'manual'),
    'revenueUsd', (select coalesce(sum(amount_usd), 0) from public.orders where status = 'paid' and method = 'card'));
end $$;

create function public.admin_list_contests() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title, 'category', c.category, 'startAt', public._ms(c.start_at), 'status', c.status,
      'perQuestionSeconds', c.per_question_seconds,
      'questionCount', (select count(*) from public.questions q where q.contest_id = c.id),
      'players', (select count(*) from public.participants p where p.contest_id = c.id)) order by c.start_at desc)
    from public.contests c), '[]'::jsonb);
end $$;

create function public.admin_get_contest(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c public.contests;
begin
  perform public._require_admin();
  select * into c from public.contests where id = p_id;
  if not found then raise exception 'Contest not found'; end if;
  return jsonb_build_object(
    'id', c.id, 'title', c.title, 'description', c.description, 'category', c.category,
    'startAt', public._ms(c.start_at), 'perQuestionSeconds', c.per_question_seconds, 'status', c.status,
    'questions', (select coalesce(jsonb_agg(jsonb_build_object(
        'text', q.text, 'options', q.options, 'correctIndex', q.correct_index, 'explanation', q.explanation) order by q.position), '[]'::jsonb)
      from public.questions q where q.contest_id = c.id),
    'leaderboard', (select coalesce(jsonb_agg(jsonb_build_object(
        'rank', b.rank, 'userId', b.user_id, 'name', b.name, 'score', b.score, 'correct', b.correct,
        'answered', b.answered, 'percent', b.percent, 'flags', b.flags) order by b.rank, b.name), '[]'::jsonb)
      from public._leaderboard(c.id) b));
end $$;

-- Create (p_id null) or edit a contest with all its questions. Started contests are locked.
create function public.admin_save_contest(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint := p_id; c public.contests; q record; v_start timestamptz; v_per int; v_status text; v_i int := 0;
begin
  perform public._require_admin();
  if btrim(coalesce(p ->> 'title', '')) = '' then raise exception 'Title is required'; end if;
  if (p ->> 'startAt') is null then raise exception 'Start time is required'; end if;
  v_start := to_timestamp((p ->> 'startAt')::bigint / 1000.0);
  v_per := (p ->> 'perQuestionSeconds')::int;
  if v_per is null or v_per < 5 or v_per > 120 then raise exception 'Seconds per question must be 5 to 120'; end if;
  v_status := case when p ->> 'status' = 'draft' then 'draft' else 'published' end;
  if jsonb_typeof(p -> 'questions') is distinct from 'array' or jsonb_array_length(p -> 'questions') < 1 then
    raise exception 'Add at least one question';
  end if;
  for q in select value as v, ordinality as n from jsonb_array_elements(p -> 'questions') with ordinality loop
    if btrim(coalesce(q.v ->> 'text', '')) = '' then raise exception 'Question %: write the question', q.n; end if;
    if jsonb_typeof(q.v -> 'options') is distinct from 'array' or jsonb_array_length(q.v -> 'options') not between 2 and 6 then
      raise exception 'Question %: needs 2 to 6 options', q.n;
    end if;
    if exists (select 1 from jsonb_array_elements_text(q.v -> 'options') o where btrim(o) = '') then
      raise exception 'Question %: an option is empty', q.n;
    end if;
    if (q.v ->> 'correctIndex') is null or (q.v ->> 'correctIndex')::int < 0
       or (q.v ->> 'correctIndex')::int >= jsonb_array_length(q.v -> 'options') then
      raise exception 'Question %: pick the correct option', q.n;
    end if;
  end loop;

  if v_id is null then
    insert into public.contests (title, description, category, start_at, per_question_seconds, status)
    values (btrim(p ->> 'title'), btrim(coalesce(p ->> 'description', '')), btrim(coalesce(nullif(p ->> 'category', ''), 'General')), v_start, v_per, v_status)
    returning id into v_id;
  else
    select * into c from public.contests where id = v_id for update;
    if not found then raise exception 'Contest not found'; end if;
    if c.start_at <= now() then raise exception 'A contest that has started cannot be edited'; end if;
    update public.contests set title = btrim(p ->> 'title'), description = btrim(coalesce(p ->> 'description', '')),
      category = btrim(coalesce(nullif(p ->> 'category', ''), 'General')), start_at = v_start,
      per_question_seconds = v_per, status = v_status where id = v_id;
    delete from public.questions where contest_id = v_id;
  end if;

  for q in select value as v from jsonb_array_elements(p -> 'questions') loop
    insert into public.questions (contest_id, position, text, options, correct_index, explanation)
    values (v_id, v_i, btrim(q.v ->> 'text'),
            (select jsonb_agg(btrim(o) order by ord) from jsonb_array_elements_text(q.v -> 'options') with ordinality t(o, ord)),
            (q.v ->> 'correctIndex')::int, btrim(coalesce(q.v ->> 'explanation', '')));
    v_i := v_i + 1;
  end loop;
  return v_id;
end $$;

create function public.admin_delete_contest(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  delete from public.contests where id = p_id;
end $$;

create function public.admin_orders(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'sessionId', o.session_id, 'amountPkr', o.amount_pkr, 'amountUsd', o.amount_usd, 'method', o.method,
      'status', o.status, 'payerReference', o.payer_reference, 'createdAt', public._ms(o.created_at),
      'userName', pr.name, 'userEmail', au.email) order by o.id desc)
    from (select * from public.orders where p_status is null or status = p_status order by id desc limit 200) o
    join public.profiles pr on pr.id = o.user_id join auth.users au on au.id = o.user_id), '[]'::jsonb);
end $$;

create function public.admin_approve_order(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return public._mark_paid(p_id);
end $$;

create function public.admin_reject_order(p_id bigint) returns void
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
  perform public._notify(v_email, 'We could not confirm your QuizHive payment',
    'Hi ' || v_name || E',\n\nWe could not match transaction ID "' || o.payer_reference ||
    E'" to a payment. Open the app and try again with the correct transaction ID, or reply to this email if you think this is a mistake.\n\nQuizHive');
end $$;

create function public.admin_sessions() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return coalesce((
    select jsonb_agg(public._session_json(t) || jsonb_build_object(
      'userName', pr.name, 'userEmail', au.email,
      'paid', (select count(*) from public.orders o where o.session_id = t.id and o.status = 'paid')) order by t.start_at desc)
    from (select * from public.tutor_sessions order by start_at desc limit 300) t
    join public.profiles pr on pr.id = t.user_id join auth.users au on au.id = t.user_id), '[]'::jsonb);
end $$;

create function public.admin_set_session_link(p_id bigint, p_link text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  if p_link !~* '^https?://' then raise exception 'Paste a full meeting link (https://...)'; end if;
  update public.tutor_sessions set meeting_link = btrim(p_link) where id = p_id;
  if not found then raise exception 'Booking not found'; end if;
end $$;

create function public.admin_set_session_status(p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tutor_sessions; v_name text; v_email text;
begin
  perform public._require_admin();
  if p_status not in ('completed', 'cancelled') then raise exception 'Invalid status'; end if;
  update public.tutor_sessions set status = p_status where id = p_id returning * into t;
  if not found then raise exception 'Booking not found'; end if;
  if p_status = 'cancelled' then
    select pr.name, au.email into v_name, v_email from public.profiles pr join auth.users au on au.id = pr.id where pr.id = t.user_id;
    perform public._notify(v_email, 'Your QuizHive session was cancelled',
      'Hi ' || v_name || E',\n\nYour session on "' || t.topic ||
      E'" could not go ahead and was cancelled. If you paid, you will be refunded. Reply to this email or book a new time in the app.\n\nQuizHive');
  end if;
end $$;

-- ================================================================ who may call what
revoke execute on all functions in schema public from public, anon, authenticated;

-- signed-in players
grant execute on function
  public.list_contests(), public.contest_state(bigint), public.join_contest(bigint),
  public.submit_answer(bigint, bigint, int), public.report_screenshot(bigint), public.get_certificate(bigint),
  public.my_results(), public.home_summary(), public.update_my_name(text), public.get_my_profile(),
  public.delete_my_account(), public.get_app_config(), public.session_slots(int, int),
  public.book_session(text, text, int, bigint), public.my_sessions(), public.cancel_session(bigint),
  public.rate_session(bigint, int, text), public.submit_manual_payment(bigint, text),
  public.create_card_order(bigint), public.cancel_card_order(bigint)
  to authenticated;

-- admins (each function also checks the caller's role)
grant execute on function
  public.admin_stats(), public.admin_list_contests(), public.admin_get_contest(bigint),
  public.admin_save_contest(bigint, jsonb), public.admin_delete_contest(bigint), public.admin_orders(text),
  public.admin_approve_order(bigint), public.admin_reject_order(bigint), public.admin_sessions(),
  public.admin_set_session_link(bigint, text), public.admin_set_session_status(bigint, text)
  to authenticated;

-- Edge Functions only (service role key, never shipped in the app)
grant execute on function
  public.mark_order_paid(bigint, text), public.claim_outbox(int), public.finish_outbox(bigint, boolean, text),
  public.queue_session_reminders()
  to service_role;
