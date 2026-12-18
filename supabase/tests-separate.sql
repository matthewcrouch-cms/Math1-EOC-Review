-- Test mode: a Separate setting group with its own unlock code. Run AFTER tests.sql. Safe to re-run.
-- Each class has two unlock codes per test: the Room code (tm_windows.code) and the Separate setting code (tm_windows.sep_code).
-- A teacher puts students in the Separate setting group once (it carries over to every test) and moves them back anytime.
-- Students in the group are unlocked only by the Separate setting code; everyone else only by the Room code.
-- Making a new code for one group never changes the other. (Replaces the per-student codes from update 18.)

create table if not exists tm_separate (
  student_id  int primary key references students(id) on delete cascade,
  added_at    timestamptz not null default now()
);
alter table tm_separate enable row level security;
revoke all on tm_separate from anon, authenticated;

alter table tm_windows add column if not exists sep_code text not null default lpad((floor(random() * 10000))::int::text, 4, '0');

-- carry over anyone who got a per-student code (update 18), then retire that setup
do $$ begin
  if to_regclass('public.tm_codes') is not null then
    insert into tm_separate(student_id) select distinct student_id from tm_codes on conflict do nothing;
  end if;
end $$;
drop function if exists tm_teacher_codes(text, text);
drop function if exists tm_teacher_sepcode(text, text, int, text);
drop table if exists tm_codes;

-- Student types the unlock code: the Separate setting code if they're in that group, otherwise the Room code
create or replace function tm_unlock(p_token text, p_test text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts; w tm_windows; sep boolean;
begin
  a := tm__attempt_for(s, p_test);
  if a.status <> 'paused' then return jsonb_build_object('status', a.status); end if;
  sep := exists (select 1 from tm_separate where student_id = s.id);
  select * into w from tm_windows where test_id = p_test and class_id = a.class_id;
  if w.test_id is null or coalesce(p_code, '') <> (case when sep then w.sep_code else w.code end) then
    perform tm__log(a.id, 'bad_code', null);
    return jsonb_build_object('status', 'paused', 'error', 'That code is not right. Ask your teacher.');   -- returned (not raised) so the attempt is logged
  end if;
  update tm_attempts set status = 'active', paused_at = null where id = a.id;
  perform tm__log(a.id, 'unlock', case when sep then 'separate setting code' else 'teacher code' end);
  return jsonb_build_object('status', 'active');
end $$;

-- Teacher: who is in the Separate setting group, and each class's Separate setting code for this test
create or replace function tm_teacher_sep(p_token text, p_test text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  insert into tm_windows(test_id, class_id) select p_test, c.id from classes c where c.teacher_id = x.teacher_id and c.active
    on conflict do nothing;   -- so every class has its codes before the test opens
  return jsonb_build_object(
    'students', coalesce((select jsonb_agg(g.student_id) from tm_separate g join students st on st.id = g.student_id where st.teacher_id = x.teacher_id), '[]'),
    'codes', coalesce((select jsonb_object_agg(w.class_id::text, w.sep_code) from tm_windows w where w.test_id = p_test), '{}'));
end $$;

-- Teacher: move a student into (true) or out of (false) the Separate setting group (applies to every test)
create or replace function tm_teacher_sepset(p_token text, p_test text, p_student int, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  if not exists (select 1 from students where id = p_student and teacher_id = x.teacher_id) then raise exception 'Student not found.'; end if;
  if p_on then insert into tm_separate(student_id) values (p_student) on conflict do nothing;
  else delete from tm_separate where student_id = p_student; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Teacher: a new Separate setting code for one class (the Room code is not changed)
create or replace function tm_teacher_sepnew(p_token text, p_test text, p_class int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test); c text; room text; tries int := 0;
begin
  if not exists (select 1 from classes where id = p_class and teacher_id = x.teacher_id) then raise exception 'Class not found.'; end if;
  insert into tm_windows(test_id, class_id) values (p_test, p_class) on conflict do nothing;
  select code into room from tm_windows where test_id = p_test and class_id = p_class;
  loop c := lpad((floor(random() * 10000))::int::text, 4, '0'); tries := tries + 1; exit when c <> room or tries > 20; end loop;
  update tm_windows set sep_code = c where test_id = p_test and class_id = p_class;
  return jsonb_build_object('ok', true, 'code', c);
end $$;

revoke all on function tm_teacher_sep(text, text) from public;
revoke all on function tm_teacher_sepset(text, text, int, boolean) from public;
revoke all on function tm_teacher_sepnew(text, text, int) from public;
grant execute on function tm_unlock(text, text, text) to anon, authenticated;
grant execute on function tm_teacher_sep(text, text) to anon, authenticated;
grant execute on function tm_teacher_sepset(text, text, int, boolean) to anon, authenticated;
grant execute on function tm_teacher_sepnew(text, text, int) to anon, authenticated;

select (select count(*) from tm_separate) as students_in_separate_setting;
