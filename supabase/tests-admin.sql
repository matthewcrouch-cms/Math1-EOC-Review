-- Test mode, teacher by teacher (admin only). Run AFTER tests.sql. Safe to re-run.
-- a_tests:      every teacher, whether Test mode is on for them, and the tests they own; plus the admin's own tests to copy
-- a_tests_set:  turn Test mode on or off for one teacher (their tests, results and grades are kept when it's off)
-- a_tests_copy: give a teacher their own copy of one of the admin's tests (questions + answer key only; no students or results).
--               Giving it again refreshes the copy's questions, except any the teacher edited on their dashboard.

create or replace function a_tests(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a teachers := _admin(p_token);
begin
  return jsonb_build_object(
    'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', te.id, 'name', te.name, 'email', te.email, 'is_admin', te.is_admin,
        'active', te.active, 'on', te.tests_enabled,
        'tests', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title,
                     'taken', (select count(*) from tm_attempts at where at.test_id = x.id)) order by x.created_at), '[]')
                  from tm_tests x where x.teacher_id = te.id)) order by te.name), '[]')
      from teachers te where te.active),
    'mine', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title,
                'questions', (select count(*) from tm_questions q where q.test_id = x.id and not q.removed)) order by x.created_at desc), '[]')
      from tm_tests x where x.teacher_id = a.id and x.title not like 'PRACTICE%'));
end $$;

create or replace function a_tests_set(p_token text, p_teacher int, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare a teachers := _admin(p_token);
begin
  if p_teacher = a.id and not p_on then raise exception 'You can''t turn Test mode off for yourself.'; end if;
  update teachers set tests_enabled = p_on where id = p_teacher;
  if not found then raise exception 'Teacher not found.'; end if;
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

revoke all on function a_tests(text) from public;
revoke all on function a_tests_set(text, int, boolean) from public;
revoke all on function a_tests_copy(text, text, int) from public;
grant execute on function a_tests(text) to anon, authenticated;
grant execute on function a_tests_set(text, int, boolean) to anon, authenticated;
grant execute on function a_tests_copy(text, text, int) to anon, authenticated;

select name, tests_enabled as test_mode_on from teachers where active order by name;
