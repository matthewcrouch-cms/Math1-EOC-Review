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

alter table released_keys add column if not exists ans jsonb;          -- structured key for checking
alter table review_state add column if not exists revealed boolean not null default false;

create table if not exists review_answers (
  student_id int not null references students(id) on delete cascade,
  class_id int not null references classes(id) on delete cascade,
  item_n int not null,
  answer jsonb not null,
  label text not null,
  correct boolean not null,
  at timestamptz not null default now(),
  primary key (student_id, item_n)
);

do $$ declare t text; begin
  foreach t in array array['released_keys','review_state','review_log','review_conf','review_answers'] loop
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
    'phase', r.phase, 'cycle', r.cycle, 'cur_item', r.cur_item, 'revealed', r.revealed,
    'submitted', (select count(*) from review_answers a join students s on s.id = a.student_id
                   where a.class_id = p_class and a.item_n = r.cur_item and s.active and not s.is_test),
    -- the spread of answers is only sent after the answer has been revealed
    'answers', case when r.revealed then (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'correct', correct, 'n', c) order by correct desc, c desc), '[]')
                   from (select a.label, a.correct, count(*) c from review_answers a join students s on s.id = a.student_id
                          where a.class_id = p_class and a.item_n = r.cur_item and s.active and not s.is_test group by a.label, a.correct) q) end,
    'cur_student', case when r.cur_student is null then null else jsonb_build_object('id', r.cur_student, 'name', (select first || ' ' || last from students where id = r.cur_student)) end,
    'done_items', to_jsonb(r.done_items),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.first || ' ' || s.last, 'done', s.id = any(r.done_students)) order by s.first, s.last), '[]')
                   from students s where s.class_id = p_class and s.active and not s.is_test),
    'keys', (select coalesce(jsonb_object_agg(n::text, jsonb_build_object('kind', kind, 'key', key, 'std', std, 'dok', dok, 'ans', ans)), '{}') from released_keys),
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
  update review_state set cur_student = sid, cur_item = item, phase = 'spun', revealed = false, updated_at = now() where class_id = p_class;
  delete from review_answers where class_id = p_class and item_n = item;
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
  update review_state set cur_item = p_item, cur_student = null, phase = 'done', revealed = false, updated_at = now() where class_id = p_class;
  delete from review_answers where class_id = p_class and item_n = p_item;
end $$;

-- p_what: 'students' | 'items' | 'all'
create or replace function t_review_reset(p_token text, p_class int, p_what text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  perform _own_class(t, p_class);
  perform _review_row(p_class);
  if p_what = 'all' then
    -- A true fresh start: round 1, every student and question back, no Recent list, no submitted answers or ratings.
    update review_state set done_students = '{}', done_items = '{}', cycle = 1 where class_id = p_class;
    delete from review_log where class_id = p_class;
    delete from review_answers where class_id = p_class;
    delete from review_conf where student_id in
      (select id from students where class_id = p_class or (is_test and teacher_id = t.id));
  else
    if p_what = 'students' then update review_state set done_students = '{}', cycle = cycle + 1 where class_id = p_class; end if;
    if p_what = 'items' then update review_state set done_items = '{}' where class_id = p_class; end if;
  end if;
  update review_state set cur_student = null, cur_item = null, phase = 'idle', revealed = false, updated_at = now() where class_id = p_class;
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
    'me_up', r.cur_student = s.id, 'revealed', r.revealed,
    'my_answer', (select answer from review_answers where student_id = s.id and item_n = r.cur_item),
    'key', case when r.revealed then (select jsonb_build_object('ans', ans, 'key', key, 'kind', kind) from released_keys where n = r.cur_item) end,
    'done_items', to_jsonb(r.done_items),
    'ratings', (select coalesce(jsonb_object_agg(item_n::text, rating), '{}') from review_conf where student_id = s.id));
end $$;

create or replace function hw_review_rate(p_token text, p_item int, p_rating int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare s students := _student(p_token); cid int := s.class_id; r review_state;
begin
  if cid is null then select id into cid from classes where teacher_id = s.teacher_id and active order by id limit 1; end if;
  r := _review_row(cid);
  if not (p_item = any(r.done_items) or (p_item = r.cur_item and (r.phase = 'done' or r.revealed))) then
    perform _err('You can rate a question once the answer is revealed.');
  end if;
  if p_rating not between 1 and 4 then perform _err('Pick a rating from 1 to 4.'); end if;
  insert into review_conf (student_id, item_n, rating) values (s.id, p_item, p_rating)
    on conflict (student_id, item_n) do update set rating = excluded.rating, at = now();
end $$;

-- Is a student's answer right? Returns {correct, label}. label groups identical answers for the post-reveal count.
create or replace function _rel_check(p_kind text, p_ans jsonb, p_given jsonb) returns jsonb
language plpgsql immutable as $$
declare v numeric; k text; ok boolean; num numeric; den numeric; raw text; lbl text;
begin
  if p_kind = 'MC' then
    if jsonb_typeof(p_given) <> 'string' or (p_given #>> '{}') !~ '^[ABCD]$' then return null; end if;
    return jsonb_build_object('correct', p_given = p_ans, 'label', p_given #>> '{}');
  elsif p_kind = 'GR' then
    raw := trim(coalesce(p_given->>'raw', ''));
    if raw = '' or jsonb_typeof(p_given->'v') <> 'number' then return null; end if;
    v := (p_given->>'v')::numeric; ok := false;
    for k in select jsonb_array_elements_text(p_ans) loop
      if k ~ '/' then num := split_part(k, '/', 1)::numeric; den := split_part(k, '/', 2)::numeric; if abs(v - num / den) < 1e-6 then ok := true; end if;
      elsif abs(v - k::numeric) < 1e-6 then ok := true; end if;
    end loop;
    return jsonb_build_object('correct', ok, 'label', trim(to_char(round(v, 4), 'FM999999990.9999'), '.'));
  else
    if jsonb_typeof(p_given) <> 'object' then return null; end if;
    ok := true;
    for k in select jsonb_object_keys(p_ans) loop
      if p_given->>k is distinct from p_ans->>k then ok := false; end if;
    end loop;
    select string_agg(key || ':' || coalesce(p_given->>key, '-'), ' ' order by key) into lbl from jsonb_object_keys(p_ans) key;
    return jsonb_build_object('correct', ok, 'label', lbl);
  end if;
end $$;

-- Student submits (or changes) an answer to the question on the board. Locked once the answer is revealed.
create or replace function hw_review_submit(p_token text, p_item int, p_answer jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s students := _student(p_token); cid int := s.class_id; r review_state; k released_keys; chk jsonb;
begin
  if cid is null then select id into cid from classes where teacher_id = s.teacher_id and active order by id limit 1; end if;
  r := _review_row(cid);
  if r.cur_item is distinct from p_item or r.phase = 'idle' then perform _err('That question is no longer on the board.'); end if;
  if r.revealed then perform _err('The answer has already been revealed.'); end if;
  select * into k from released_keys where n = p_item;
  chk := _rel_check(k.kind, k.ans, p_answer);
  if chk is null then perform _err('Finish your answer before you submit.'); end if;
  insert into review_answers (student_id, class_id, item_n, answer, label, correct)
    values (s.id, cid, p_item, p_answer, chk->>'label', (chk->>'correct')::boolean)
    on conflict (student_id, item_n) do update set class_id = excluded.class_id, answer = excluded.answer, label = excluded.label, correct = excluded.correct, at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function t_review_reveal(p_token text, p_class int, p_on boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  perform _own_class(t, p_class);
  update review_state set revealed = p_on, updated_at = now() where class_id = p_class and cur_item is not null;
end $$;

do $$ declare f text; begin
  foreach f in array array['_review_row(int)','_short_name(int)','_own_class(teachers,int)','_rel_check(text,jsonb,jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['t_review(text,int)','t_review_spin(text,int)','t_review_act(text,int,text)','t_review_show(text,int,int)',
    't_review_reset(text,int,text)','hw_review(text)','hw_review_rate(text,int,int)','hw_review_submit(text,int,jsonb)','t_review_reveal(text,int,boolean)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
