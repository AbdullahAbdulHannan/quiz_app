-- Include the most recent small visual in context so a follow-up can reuse its data.
create or replace function public.math_thread_context(p_user uuid, p_thread uuid, p_request text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_thread public.math_threads;
  v_turn public.math_turns;
  v_context jsonb;
  v_visual_position int;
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

  select max(position) into v_visual_position from public.math_turns
  where thread_id = p_thread and position <= v_thread.revision
    and (position = 1 or position > v_thread.revision - 5)
    and jsonb_array_length(solution -> 'visuals') > 0
    and octet_length((solution -> 'visuals')::text) <= 12000;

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
  ) || case when position = v_visual_position then jsonb_build_object('visuals', solution -> 'visuals') else '{}'::jsonb end
  order by position), '[]'::jsonb)
  into v_context
  from public.math_turns
  where thread_id = p_thread and position <= v_thread.revision
    and (position = 1 or position > v_thread.revision - 5);

  return jsonb_build_object('revision', v_thread.revision, 'context', v_context);
end;
$$;
