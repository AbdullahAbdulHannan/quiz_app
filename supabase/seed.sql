-- Sample contests so a fresh project is not empty. Run once in the SQL editor (or `supabase db reset` runs it for you).
do $$
declare v_id bigint;
begin
  if not exists (select 1 from public.contests where title = 'General Knowledge Warm-up') then
    insert into public.contests (title, description, category, start_at, per_question_seconds)
    values ('General Knowledge Warm-up', 'Five quick questions to try the app.', 'General', now() + interval '1 day', 15)
    returning id into v_id;
    insert into public.questions (contest_id, position, text, options, correct_index, explanation) values
      (v_id, 0, 'Which planet is known as the Red Planet?', '["Venus","Mars","Jupiter","Mercury"]', 1, 'Iron oxide on the surface gives Mars its red colour.'),
      (v_id, 1, 'What is the capital of Pakistan?', '["Karachi","Lahore","Islamabad","Peshawar"]', 2, 'Islamabad became the capital in the 1960s.'),
      (v_id, 2, 'How many bits are in a byte?', '["4","8","16","32"]', 1, 'One byte is 8 bits.'),
      (v_id, 3, 'Which gas do plants take in for photosynthesis?', '["Oxygen","Nitrogen","Carbon dioxide","Hydrogen"]', 2, 'Plants use CO2 and water to make glucose.'),
      (v_id, 4, 'What does CPU stand for?', '["Central Processing Unit","Computer Personal Unit","Core Power Unit","Central Program Utility"]', 0, '');
  end if;
  if not exists (select 1 from public.contests where title = 'Computer Science Basics') then
    insert into public.contests (title, description, category, start_at, per_question_seconds)
    values ('Computer Science Basics', 'Data structures and networks, beginner level.', 'Computer Science', now() + interval '2 days', 20)
    returning id into v_id;
    insert into public.questions (contest_id, position, text, options, correct_index, explanation) values
      (v_id, 0, 'Which data structure works first in, first out?', '["Stack","Queue","Tree","Graph"]', 1, 'A queue serves the oldest item first.'),
      (v_id, 1, 'What does HTTP stand for?', '["HyperText Transfer Protocol","High Transfer Text Protocol","Hyper Terminal Tool Protocol","Host Text Transport Process"]', 0, ''),
      (v_id, 2, 'Binary search needs the data to be...', '["Random","Sorted","Unique","Numeric only"]', 1, 'Halving the range only works on sorted data.');
  end if;
end $$;
