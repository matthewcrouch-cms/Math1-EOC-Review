-- Test mode: Desmos by section. Run AFTER tests.sql and tests-admin.sql. Safe to re-run.
-- A test with more than one section can turn Desmos on for some sections and off for others
-- (e.g. Section I calculator active, Section II calculator inactive). Set it on the test's Settings tab.
-- tm_tests.calc_parts: null = every section follows the test's Desmos setting; otherwise the section numbers that get Desmos.
-- (tests.sql already has these changes for new installs; this file updates an existing one.)

alter table tm_tests add column if not exists calc_parts int[];

create or replace function tm_state(p_token text, p_test text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts; t tm_tests; qs jsonb; np int; later int; later_frq boolean;
begin
  a := tm__attempt_for(s, p_test);
  select * into t from tm_tests where id = p_test;
  update tm_attempts set last_seen = now() where id = a.id;
  if a.status <> 'submitted' then
    select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'context', q.context, 'prompt', q.prompt, 'suffix', q.suffix, 'grp', q.grp,
             'part', q.part, 'label', q.label, 'spec', q.spec, 'points', case when q.kind = 'frq' then q.points end,
             'choices', (select coalesce(jsonb_agg((select c from jsonb_array_elements(q.choices) c where c->>'id' = cid #>> '{}') order by o), '[]')
                           from jsonb_array_elements(coalesce(a.qorder->'c'->q.id, (select jsonb_agg(c->'id') from jsonb_array_elements(q.choices) c))) with ordinality as e(cid, o)))
           order by k.o)
      into qs
      from jsonb_array_elements_text(a.qorder->'q') with ordinality as k(qid, o)
      join tm_questions q on q.id = k.qid
     where q.part = a.part and not q.removed;
    select count(*), coalesce(bool_and(q.kind = 'frq'), false) into later, later_frq
      from jsonb_array_elements_text(a.qorder->'q') k(qid) join tm_questions q on q.id = k.qid where q.part > a.part and not q.removed;
  end if;
  np := tm__parts(a.id);
  return jsonb_build_object('title', t.title, 'status', a.status, 'now', now(), 'deadline', a.deadline,
    'allow_back', t.allow_back, 'calculator', case when t.calc_parts is null then t.calculator else a.part = any(t.calc_parts) end,
    'next_calculator', case when t.calc_parts is null then t.calculator else (a.part + 1) = any(t.calc_parts) end, 'pauses', a.pauses,
    'part', a.part, 'parts', np, 'later_count', coalesce(later, 0), 'later_frq', coalesce(later_frq, false),
    'answers', case when a.status <> 'submitted' then
      (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(a.answers) e join tm_questions q on q.id = e.key where q.part = a.part) end,
    'questions', qs);
end $$;

create or replace function tm_teacher_tests(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t int := tm__tid(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'minutes', x.minutes,
      'allow_back', x.allow_back, 'calculator', x.calculator, 'calc_parts', to_jsonb(x.calc_parts), 'shuffle_questions', x.shuffle_questions, 'shuffle_choices', x.shuffle_choices,
      'parts', (select coalesce(max(q.part), 1) from tm_questions q where q.test_id = x.id and not q.removed),
      'questions', (select count(*) from tm_questions q where q.test_id = x.id and q.version = 'A' and not q.removed),
      'removed', (select count(*) from tm_questions q where q.test_id = x.id and q.removed),
      'frq', (select count(*) from tm_questions q where q.test_id = x.id and q.kind = 'frq' and q.version = 'A' and not q.removed),
      'versions', (select coalesce(jsonb_agg(distinct q.version), '[]') from tm_questions q where q.test_id = x.id),
      'possible', tm__possible(x.id, 'A'),
      'windows', (select coalesce(jsonb_agg(jsonb_build_object('section', c.id, 'label', c.name,
                     'is_open', coalesce(w.is_open, false), 'code', w.code, 'version', coalesce(w.version, 'A'), 'released', coalesce(w.released, false), 'minutes', w.minutes,
                     'started', (select count(*) from tm_attempts a where a.test_id = x.id and a.class_id = c.id),
                     'submitted', (select count(*) from tm_attempts a where a.test_id = x.id and a.class_id = c.id and a.status = 'submitted'),
                     'students', (select count(*) from students st where st.class_id = c.id and st.active and not st.is_test))
                   order by c.name, c.id), '[]')
                   from classes c left join tm_windows w on w.test_id = x.id and w.class_id = c.id where c.teacher_id = t and c.active))
    order by x.created_at desc) from tm_tests x where x.teacher_id = t), '[]');
end $$;

create or replace function tm_teacher_settings(p_token text, p_test text, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  update tm_tests set
    minutes = coalesce((p_settings->>'minutes')::int, minutes),
    allow_back = coalesce((p_settings->>'allow_back')::boolean, allow_back),
    calculator = coalesce((p_settings->>'calculator')::boolean, calculator),
    calc_parts = case when p_settings ? 'calc_parts' then
                   (select array_agg(v::int order by v::int) from jsonb_array_elements_text(case when jsonb_typeof(p_settings->'calc_parts') = 'array' then p_settings->'calc_parts' end) v)
                 else calc_parts end,
    shuffle_questions = coalesce((p_settings->>'shuffle_questions')::boolean, shuffle_questions),
    shuffle_choices = coalesce((p_settings->>'shuffle_choices')::boolean, shuffle_choices),
    title = coalesce(nullif(p_settings->>'title', ''), title)
  where id = p_test;
  return jsonb_build_object('ok', true);
end $$;

create or replace function a_tests_copy(p_token text, p_test text, p_teacher int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare a teachers := _admin(p_token); src tm_tests; nid text := p_test || '-t' || p_teacher; existed boolean;
begin
  select * into src from tm_tests where id = p_test and teacher_id = a.id;
  if src.id is null then raise exception 'That test isn''t one of yours.'; end if;
  if p_teacher = a.id then raise exception 'That''s already your test.'; end if;
  if not exists (select 1 from teachers where id = p_teacher and active) then raise exception 'Teacher not found.'; end if;
  existed := exists (select 1 from tm_tests where id = nid);
  insert into tm_tests(id, teacher_id, title, minutes, allow_back, calculator, calc_parts, shuffle_questions, shuffle_choices)
    values (nid, p_teacher, src.title, src.minutes, src.allow_back, src.calculator, src.calc_parts, src.shuffle_questions, src.shuffle_choices)
    on conflict (id) do nothing;
  insert into tm_questions(id, test_id, version, sort, grp, kind, context, prompt, choices, fixed_choices, answer, points, suffix, spec, part, label, removed)
    select q.id || '-t' || p_teacher, nid, q.version, q.sort, q.grp, q.kind, q.context, q.prompt, q.choices, q.fixed_choices, q.answer, q.points,
           q.suffix, q.spec, q.part, q.label, q.removed
      from tm_questions q where q.test_id = p_test
    on conflict (id) do update set version = excluded.version, sort = excluded.sort, grp = excluded.grp, kind = excluded.kind, context = excluded.context,
      prompt = excluded.prompt, choices = excluded.choices, fixed_choices = excluded.fixed_choices, answer = excluded.answer, points = excluded.points,
      suffix = excluded.suffix, spec = excluded.spec, part = excluded.part, label = excluded.label, removed = excluded.removed
      where tm_questions.edited_at is null and tm_questions.test_id = nid;
  update teachers set tests_enabled = true where id = p_teacher and not tests_enabled;
  return jsonb_build_object('ok', true, 'id', nid, 'refreshed', existed,
    'questions', (select count(*) from tm_questions where test_id = nid and not removed));
end $$;
