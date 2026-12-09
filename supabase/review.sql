-- =====================================================================
-- In-Class Review (released EOC items + spinner + student confidence)
-- Safe to re-run. Answer keys for the released items load separately (released_keys.sql).
-- =====================================================================

create table if not exists released_keys (
  n int primary key,
  kind text not null,          -- MC, GR, DD, TD
  key text not null,
  std text,
  dok int
);

create table if not exists review_state (
  class_id int primary key references classes(id) on delete cascade,
  done_students int[] not null default '{}',
  done_items int[] not null default '{}',
  cur_student int references students(id) on delete set null,
  cur_item int,
  phase text not null default 'idle',   -- idle | spun | done
  cycle int not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists review_log (
  id bigserial primary key,
  class_id int not null references classes(id) on delete cascade,
  student_id int references students(id) on delete set null,
  item_n int,
  action text not null,                 -- done | put_back
  at timestamptz not null default now()
);

create table if not exists review_conf (
  student_id int not null references students(id) on delete cascade,
  item_n int not null,
  rating smallint not null check (rating between 1 and 4),
  at timestamptz not null default now(),
  primary key (student_id, item_n)
);

do $$ declare t text; begin
  foreach t in array array['released_keys','review_state','review_log','review_conf'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

create or replace function _review_row(p_class int) returns review_state
language plpgsql volatile security definer set search_path = public as $$
declare r review_state;
begin
  insert into review_state (class_id) values (p_class) on conflict do nothing;
  select * into r from review_state where class_id = p_class;
  return r;
end $$;

create or replace function _short_name(p_student int) returns text
language sql stable security definer set search_path = public as $$
  select first || ' ' || left(last, 1) || '.' from students where id = p_student $$;

create or replace function _own_class(t teachers, p_class int) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from classes where id = p_class and teacher_id = t.id) then perform _err('Class not found.'); end if;
end $$;

-- Everything the teacher's In-Class Review screen needs for one class.
create or replace function t_review(p_token text, p_class int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token); r review_state;
begin
  perform _own_class(t, p_class);
  r := _review_row(p_class);
  return jsonb_build_object(
    'phase', r.phase, 'cycle', r.cycle, 'cur_item', r.cur_item,
    'cur_student', case when r.cur_student is null then null else jsonb_build_object('id', r.cur_student, 'name', (select first || ' ' || last from students where id = r.cur_student)) end,
    'done_items', to_jsonb(r.done_items),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.first || ' ' || s.last, 'done', s.id = any(r.done_students)) order by s.first, s.last), '[]')
                   from students s where s.class_id = p_class and s.active and not s.is_test),
    'keys', (select coalesce(jsonb_object_agg(n::text, jsonb_build_object('kind', kind, 'key', key, 'std', std, 'dok', dok)), '{}') from released_keys),
    'conf', (select coalesce(jsonb_object_agg(item_n::text, counts), '{}') from (
               select c.item_n, jsonb_build_array(count(*) filter (where rating = 1), count(*) filter (where rating = 2),
                                                 count(*) filter (where rating = 3), count(*) filter (where rating = 4)) counts
                 from review_conf c join students s on s.id = c.student_id
                where s.class_id = p_class and not s.is_test group by c.item_n) q),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('n', l.item_n, 'name', _short_name(l.student_id), 'action', l.action, 'at', l.at) order by l.at desc), '[]')
              from (select * from review_log where class_id = p_class order by at desc limit 60) l));
end $$;

-- Pick a random student and a random question the class hasn't finished. Server-side, so the spin is fair.
create or replace function t_review_spin(p_token text, p_class int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token); r review_state; sid int; item int; refilled boolean := false;
begin
  perform _own_class(t, p_class);
  r := _review_row(p_class);
  if r.phase = 'spun' then perform _err('Finish this question or put the student back before spinning again.'); end if;
  select n into item from generate_series(1, 50) n where not n = any(r.done_items) order by random() limit 1;
  if item is null then perform _err('Every question has been done. Use Reset → Questions to start over.'); end if;
  select id into sid from students where class_id = p_class and active and not is_test and not id = any(r.done_students) order by random() limit 1;
  if sid is null then
    -- everyone has had a turn: start a new round of students
    update review_state set done_students = '{}', cycle = cycle + 1 where class_id = p_class;
    refilled := true;
    select id into sid from students where class_id = p_class and active and not is_test order by random() limit 1;
    if sid is null then perform _err('This class has no students yet.'); end if;
  end if;
  update review_state set cur_student = sid, cur_item = item, phase = 'spun', updated_at = now() where class_id = p_class;
  return jsonb_build_object('student', sid, 'item', item, 'new_round', refilled);
end $$;

-- p_action: 'done' (remove student + question), 'put_back' (student returns, question stays), 'close' (hide the finished question)
create or replace function t_review_act(p_token text, p_class int, p_action text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token); r review_state;
begin
  perform _own_class(t, p_class);
  r := _review_row(p_class);
  if p_action = 'done' then
    if r.phase <> 'spun' then perform _err('Spin first.'); end if;
    update review_state set done_students = array_append(done_students, r.cur_student), done_items = array_append(done_items, r.cur_item),
      phase = 'done', updated_at = now() where class_id = p_class;
    insert into review_log (class_id, student_id, item_n, action) values (p_class, r.cur_student, r.cur_item, 'done');
  elsif p_action = 'put_back' then
    if r.phase <> 'spun' then perform _err('There is no student to put back.'); end if;
    update review_state set cur_student = null, cur_item = null, phase = 'idle', updated_at = now() where class_id = p_class;
    insert into review_log (class_id, student_id, item_n, action) values (p_class, r.cur_student, r.cur_item, 'put_back');
  elsif p_action = 'close' then
    update review_state set cur_student = null, cur_item = null, phase = 'idle', updated_at = now() where class_id = p_class and phase = 'done';
  else perform _err('Unknown action.'); end if;
end $$;

-- Manually choose a question (e.g. to re-teach). Keeps the current student, or none.
create or replace function t_review_show(p_token text, p_class int, p_item int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  perform _own_class(t, p_class);
  perform _review_row(p_class);
  if p_item not between 1 and 50 then perform _err('Pick a question from 1 to 50.'); end if;
  update review_state set cur_item = p_item, cur_student = null, phase = 'done', updated_at = now() where class_id = p_class;
end $$;

-- p_what: 'students' | 'items' | 'all'
create or replace function t_review_reset(p_token text, p_class int, p_what text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  perform _own_class(t, p_class);
  perform _review_row(p_class);
  if p_what in ('students', 'all') then update review_state set done_students = '{}', cycle = cycle + 1 where class_id = p_class; end if;
  if p_what in ('items', 'all') then update review_state set done_items = '{}' where class_id = p_class; end if;
  update review_state set cur_student = null, cur_item = null, phase = 'idle', updated_at = now() where class_id = p_class;
end $$;

-- Student: what's on the board right now for my class, plus my confidence ratings.
create or replace function hw_review(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s students := _student(p_token); cid int := s.class_id; r review_state;
begin
  if cid is null then
    select id into cid from classes where teacher_id = s.teacher_id and active order by id limit 1;
  end if;
  if cid is null then return jsonb_build_object('phase', 'none'); end if;
  r := _review_row(cid);
  return jsonb_build_object(
    'phase', r.phase, 'cur_item', r.cur_item, 'rev', extract(epoch from r.updated_at),
    'cur_student', case when r.cur_student is null then null else _short_name(r.cur_student) end,
    'me_up', r.cur_student = s.id,
    'done_items', to_jsonb(r.done_items),
    'ratings', (select coalesce(jsonb_object_agg(item_n::text, rating), '{}') from review_conf where student_id = s.id));
end $$;

create or replace function hw_review_rate(p_token text, p_item int, p_rating int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare s students := _student(p_token); cid int := s.class_id; r review_state;
begin
  if cid is null then select id into cid from classes where teacher_id = s.teacher_id and active order by id limit 1; end if;
  r := _review_row(cid);
  if not (p_item = any(r.done_items) or (p_item = r.cur_item and r.phase = 'done')) then
    perform _err('You can rate a question after your class finishes it.');
  end if;
  if p_rating not between 1 and 4 then perform _err('Pick a rating from 1 to 4.'); end if;
  insert into review_conf (student_id, item_n, rating) values (s.id, p_item, p_rating)
    on conflict (student_id, item_n) do update set rating = excluded.rating, at = now();
end $$;

do $$ declare f text; begin
  foreach f in array array['_review_row(int)','_short_name(int)','_own_class(teachers,int)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['t_review(text,int)','t_review_spin(text,int)','t_review_act(text,int,text)','t_review_show(text,int,int)',
    't_review_reset(text,int,text)','hw_review(text)','hw_review_rate(text,int,int)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
