-- Test mode: separate-location unlock codes. Run AFTER tests.sql. Safe to re-run.
-- A teacher can give one student their own 4-digit unlock code for a test (for a student testing in another room).
-- Only that code unlocks that student's test, and making a new class code ("↻") doesn't change it.
-- Students without their own code work exactly as before (the class code).

create table if not exists tm_codes (
  test_id     text not null references tm_tests(id) on delete cascade,
  student_id  int  not null references students(id) on delete cascade,
  code        text not null,
  primary key (test_id, student_id)
);
alter table tm_codes enable row level security;
revoke all on tm_codes from anon, authenticated;

-- Student types the unlock code: their own code if they have one, otherwise the class code
create or replace function tm_unlock(p_token text, p_test text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts; w tm_windows; own text;
begin
  a := tm__attempt_for(s, p_test);
  if a.status <> 'paused' then return jsonb_build_object('status', a.status); end if;
  select code into own from tm_codes where test_id = p_test and student_id = s.id;
  if own is not null then
    if coalesce(p_code, '') <> own then
      perform tm__log(a.id, 'bad_code', null);
      return jsonb_build_object('status', 'paused', 'error', 'That code is not right. Ask your teacher.');
    end if;
  else
    select * into w from tm_windows where test_id = p_test and class_id = a.class_id;
    if w.test_id is null or coalesce(p_code, '') <> w.code then
      perform tm__log(a.id, 'bad_code', null);
      return jsonb_build_object('status', 'paused', 'error', 'That code is not right. Ask your teacher.');   -- returned (not raised) so the attempt is logged
    end if;
  end if;
  update tm_attempts set status = 'active', paused_at = null where id = a.id;
  perform tm__log(a.id, 'unlock', case when own is not null then 'separate-location code' else 'teacher code' end);
  return jsonb_build_object('status', 'active');
end $$;

-- Teacher: every separate-location code for a test, as {student id: code}
create or replace function tm_teacher_codes(p_token text, p_test text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  return coalesce((select jsonb_object_agg(student_id::text, code) from tm_codes where test_id = p_test), '{}'::jsonb);
end $$;

-- Teacher: give a student their own code ('on'), a new one ('new'), or go back to the class code ('off')
create or replace function tm_teacher_sepcode(p_token text, p_test text, p_student int, p_action text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test); c text; tries int := 0;
begin
  if not exists (select 1 from students where id = p_student and teacher_id = x.teacher_id) then raise exception 'Student not found.'; end if;
  if p_action = 'off' then
    delete from tm_codes where test_id = p_test and student_id = p_student;
    return jsonb_build_object('ok', true, 'code', null);
  elsif p_action in ('on', 'new') then
    loop   -- a code that isn't any class code for this test
      c := lpad((floor(random() * 10000))::int::text, 4, '0'); tries := tries + 1;
      exit when tries > 20 or not exists (select 1 from tm_windows where test_id = p_test and code = c);
    end loop;
    insert into tm_codes(test_id, student_id, code) values (p_test, p_student, c)
      on conflict (test_id, student_id) do update set code = excluded.code;
    return jsonb_build_object('ok', true, 'code', c);
  end if;
  raise exception 'Unknown action.';
end $$;

revoke all on function tm_teacher_codes(text, text) from public;
revoke all on function tm_teacher_sepcode(text, text, int, text) from public;
grant execute on function tm_unlock(text, text, text) to anon, authenticated;
grant execute on function tm_teacher_codes(text, text) to anon, authenticated;
grant execute on function tm_teacher_sepcode(text, text, int, text) to anon, authenticated;

select 'Separate-location codes are ready' as status;
