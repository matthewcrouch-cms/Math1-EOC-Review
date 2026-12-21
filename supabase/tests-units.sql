-- Test mode: unit tiles. Run AFTER tests.sql, tests-admin.sql and tests-calc.sql. Safe to re-run.
-- Each test gets a unit (1-8), a type (unit test / retest / other) and a semester, so the Tests tab can show
-- one tile per unit with the unit test and the retest side by side. Existing tests are tagged from their titles
-- ("Unit 7 Retest" -> unit 7, retest). Change any of it on the test's Settings tab.
-- The site works before this file is run: it reads the unit and type from each title until then.

alter table tm_tests add column if not exists unit int check (unit between 1 and 12);
alter table tm_tests add column if not exists kind text check (kind in ('test', 'retest', 'other'));
alter table tm_tests add column if not exists term text;

-- tag tests that don't have a unit/type yet, from their titles
update tm_tests set
  unit = coalesce(unit, nullif(substring(title from '(?i)unit\s*([0-9]+)'), '')::int),
  kind = coalesce(kind, case when title ~* '(practice|demo|fake)' then 'other'
                             when title ~* 're-?test' then 'retest'
                             when title ~* 'unit\s*[0-9]' then 'test' else 'other' end),
  term = coalesce(term, case when created_at < '2027-01-20' then 'Fall 2026' else 'Spring 2027' end)
where unit is null or kind is null or term is null;

create or replace function tm_teacher_tests(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t int := tm__tid(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'minutes', x.minutes,
      'allow_back', x.allow_back, 'calculator', x.calculator, 'calc_parts', to_jsonb(x.calc_parts), 'shuffle_questions', x.shuffle_questions, 'shuffle_choices', x.shuffle_choices,
      'unit', x.unit, 'kind', x.kind, 'term', x.term, 'created_at', x.created_at,
      'to_grade', (select count(*) from tm_attempts a join students st on st.id = a.student_id where a.test_id = x.id and a.status = 'submitted' and not st.is_test and tm__pending(a.id) > 0),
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

-- Set a test's unit, type and semester (Settings tab)
create or replace function tm_teacher_test_meta(p_token text, p_test text, p_unit int, p_kind text, p_term text) returns void
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  if p_kind is not null and p_kind not in ('test', 'retest', 'other') then raise exception 'Type must be unit test, retest or other.'; end if;
  update tm_tests set unit = p_unit, kind = coalesce(p_kind, 'other'), term = nullif(trim(p_term), '') where id = x.id;
end $$;
revoke all on function tm_teacher_test_meta(text, text, int, text, text) from public;
grant execute on function tm_teacher_test_meta(text, text, int, text, text) to anon, authenticated;
