-- =====================================================================
-- Math 1 EOC Review · TEST MODE (secure quizzes & tests)
-- Ported from the AP Stats platform (36_test_mode_edit.sql) to this site's
-- students / classes / student_sessions / teacher_sessions.
-- Students use their homework login. Answers never leave the server; scores stay
-- hidden until the teacher releases them. No questions or student data in this file.
-- Paste into Supabase -> SQL Editor -> Run. Safe to re-run.
-- =====================================================================

-- Which teachers can use Test mode (trial: the platform admin only).
alter table teachers add column if not exists tests_enabled boolean not null default false;
update teachers set tests_enabled = true where is_admin and not tests_enabled;

create table if not exists tm_tests (
  id               text primary key,
  teacher_id       int  not null references teachers(id) on delete cascade,
  title            text not null,
  minutes          int  not null default 90,
  allow_back       boolean not null default true,
  calculator       boolean not null default true,
  shuffle_questions boolean not null default true,
  shuffle_choices  boolean not null default true,
  created_at       timestamptz not null default now()
);
-- Desmos per section: null = every section follows `calculator`; otherwise the section numbers that get Desmos (e.g. {1})
alter table tm_tests add column if not exists calc_parts int[];

create table if not exists tm_questions (
  id          text primary key,
  test_id     text not null references tm_tests(id) on delete cascade,
  version     text not null default 'A',
  sort        int  not null,
  grp         text,                                  -- questions sharing a context stay together, in order
  kind        text not null,
  context     text,                                  -- shared stem / table / figure (HTML)
  prompt      text not null,                         -- HTML
  choices     jsonb not null default '[]'::jsonb,    -- [{id, html}]
  fixed_choices boolean not null default false,      -- don't shuffle (e.g. "All of the above")
  answer      jsonb not null,                        -- SECRET: {"id":"C"} or {"v":[...],"tol":0.01} or {"elements":[...]}
  points      numeric not null default 1,
  suffix      text,
  spec        jsonb,                                 -- free response: {"fields":[{id,type,label,...}]}
  part        int not null default 1,                -- section number
  label       text,                                  -- e.g. "2(a)"
  removed     boolean not null default false,        -- thrown out: hidden, not scored, answers kept
  edited_at   timestamptz                            -- changed from the dashboard (a question file never overwrites it)
);
alter table tm_questions drop constraint if exists tm_questions_kind_check;
alter table tm_questions add constraint tm_questions_kind_check check (kind in ('mc','numeric','frq'));

-- One row per class that can take a test: open/close, unlock code, release
create table if not exists tm_windows (
  test_id     text not null references tm_tests(id) on delete cascade,
  class_id    int  not null references classes(id) on delete cascade,
  is_open     boolean not null default false,
  opened_at   timestamptz,
  code        text not null default lpad((floor(random() * 10000))::int::text, 4, '0'),
  version     text not null default 'A',               -- 'A' / 'B' for the class, or 'mix' = each slot randomly A or B per student
  minutes     int,                                     -- overrides tm_tests.minutes when set
  released    boolean not null default false,
  released_at timestamptz,
  primary key (test_id, class_id)
);

create table if not exists tm_attempts (
  id           bigserial primary key,
  test_id      text not null references tm_tests(id) on delete cascade,
  student_id   int  not null references students(id) on delete cascade,
  class_id     int,                                    -- null for the teacher's test student
  version      text not null default 'A',
  started_at   timestamptz not null default now(),
  deadline     timestamptz not null,
  status       text not null default 'active' check (status in ('active','paused','submitted')),
  submitted_at timestamptz,
  auto_submitted boolean not null default false,
  paused_at    timestamptz,
  pauses       int not null default 0,
  extra_min    int not null default 0,
  part         int not null default 1,
  qorder       jsonb not null default '{}'::jsonb,     -- {"q":[ids], "c":{qid:[choice ids]}}
  answers      jsonb not null default '{}'::jsonb,     -- {qid: value}
  last_seen    timestamptz,
  unique (test_id, student_id)
);

create table if not exists tm_events (
  id          bigserial primary key,
  attempt_id  bigint not null references tm_attempts(id) on delete cascade,
  at          timestamptz not null default now(),
  kind        text not null,
  detail      text
);
create index if not exists tm_events_attempt on tm_events(attempt_id);

alter table tm_windows alter column version set default 'A';
update tm_windows w set version = 'A' where version = 'mix' and not exists (select 1 from tm_attempts a where a.test_id = w.test_id and a.class_id = w.class_id);

-- Per-student version (e.g. Version B = scaffolded, for students who need it). Overrides the class setting.
create table if not exists tm_assign (
  test_id     text not null references tm_tests(id) on delete cascade,
  student_id  int  not null references students(id) on delete cascade,
  version     text not null,
  primary key (test_id, student_id)
);

-- Teacher-confirmed free-response scores (one row per student per part)
create table if not exists tm_grades (
  attempt_id  bigint not null references tm_attempts(id) on delete cascade,
  q_id        text   not null references tm_questions(id) on delete cascade,
  elements    jsonb  not null default '{}'::jsonb,
  points      numeric not null,
  comment     text,
  graded_at   timestamptz not null default now(),
  primary key (attempt_id, q_id)
);
-- auto = scored by the dashboard's checker (sure answers only); a teacher's own score is never replaced by it
alter table tm_grades add column if not exists auto boolean not null default false;

alter table tm_tests     enable row level security;
alter table tm_questions enable row level security;
alter table tm_windows   enable row level security;
alter table tm_attempts  enable row level security;
alter table tm_events    enable row level security;
alter table tm_grades    enable row level security;
alter table tm_assign    enable row level security;
revoke all on tm_tests, tm_questions, tm_windows, tm_attempts, tm_events, tm_grades, tm_assign from anon, authenticated;

-- ---------------------------------------------------------------- helpers
-- Numbers: commas allowed; fractions like 3/4 or -7/2 count as their value.
create or replace function tm__num(p text) returns numeric
language plpgsql immutable as $$
declare s text := replace(replace(trim(coalesce(p, '')), ',', ''), '−', '-'); m text[];
begin
  m := regexp_match(s, '^(-?\d*\.?\d+)\s*/\s*(-?\d*\.?\d+)$');
  if m is not null then
    if m[2]::numeric = 0 then return null; end if;
    return m[1]::numeric / m[2]::numeric;
  end if;
  return s::numeric;
exception when others then return null;
end $$;

create or replace function tm__correct(q tm_questions, v jsonb) returns boolean
language plpgsql immutable as $$
declare x numeric; t numeric; ok boolean := false; c jsonb;
begin
  if v is null or v = 'null'::jsonb then return false; end if;
  if q.kind = 'frq' then return false; end if;
  if q.kind = 'mc' then return (v #>> '{}') = (q.answer ->> 'id'); end if;
  x := tm__num(v #>> '{}');
  if x is null then return false; end if;
  t := coalesce((q.answer ->> 'tol')::numeric, 0);
  for c in select * from jsonb_array_elements(case when jsonb_typeof(q.answer -> 'v') = 'array' then q.answer -> 'v' else jsonb_build_array(q.answer -> 'v') end) loop
    if abs(x - (c #>> '{}')::numeric) <= t + 1e-9 then ok := true; end if;
  end loop;
  return ok;
end $$;

create or replace function tm__score(p_attempt bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when q.kind = 'frq' then coalesce(g.points, 0)
                           when tm__correct(q, a.answers -> q.id) then q.points else 0 end), 0)
    from tm_attempts a join tm_questions q on q.test_id = a.test_id and (a.qorder->'q') ? q.id and not q.removed
    left join tm_grades g on g.attempt_id = a.id and g.q_id = q.id
   where a.id = p_attempt;
$$;

create or replace function tm__pending(p_attempt bigint) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from tm_attempts a join tm_questions q on q.test_id = a.test_id and (a.qorder->'q') ? q.id and q.kind = 'frq' and not q.removed
   where a.id = p_attempt and not exists (select 1 from tm_grades g where g.attempt_id = a.id and g.q_id = q.id);
$$;

create or replace function tm__possible_att(p_attempt bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(q.points), 0) from tm_attempts a join tm_questions q on q.test_id = a.test_id and (a.qorder->'q') ? q.id and not q.removed
   where a.id = p_attempt;
$$;

create or replace function tm__possible(p_test text, p_version text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(points), 0) from tm_questions where test_id = p_test and version = p_version and not removed;
$$;

create or replace function tm__expire(p_attempt bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update tm_attempts set status = 'submitted', submitted_at = deadline, auto_submitted = true
   where id = p_attempt and status <> 'submitted' and now() > deadline + interval '20 seconds';
  if found then insert into tm_events(attempt_id, kind, detail) values (p_attempt, 'auto_submit', 'time ran out'); end if;
end $$;

create or replace function tm__log(p_attempt bigint, p_kind text, p_detail text default null) returns void
language sql security definer set search_path = public as $$
  insert into tm_events(attempt_id, kind, detail) values (p_attempt, p_kind, left(p_detail, 300));
$$;

create or replace function tm__parts(p_attempt bigint) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(max(q.part), 1) from tm_attempts a join tm_questions q on q.test_id = a.test_id and (a.qorder->'q') ? q.id and not q.removed where a.id = p_attempt;
$$;

-- ---------------------------------------------------------------- student side
create or replace function tm_student_home(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); r jsonb;
begin
  perform tm__expire(a.id) from tm_attempts a where a.student_id = s.id and a.status <> 'submitted';
  select coalesce(jsonb_agg(x order by x->>'title'), '[]') into r from (
    select jsonb_build_object('id', t.id, 'title', t.title,
      'minutes', coalesce(w.minutes, t.minutes) + coalesce(a.extra_min, 0),
      'open', coalesce(w.is_open, false) or s.is_test,
      'status', coalesce(a.status, 'not_started'),
      'released', coalesce(w.released, false) and a.status = 'submitted',
      'score', case when coalesce(w.released, false) and a.status = 'submitted' then tm__score(a.id) end,
      'possible', case when coalesce(w.released, false) and a.status = 'submitted' then tm__possible_att(a.id) end) x
    from tm_tests t
    left join tm_windows w on w.test_id = t.id and w.class_id = s.class_id
    left join tm_attempts a on a.test_id = t.id and a.student_id = s.id
    where t.teacher_id = s.teacher_id
      and (w.is_open or a.id is not null or s.is_test)
  ) z;
  return jsonb_build_object('name', s.first || ' ' || s.last, 'is_test', s.is_test, 'tests', r,
    'teacher', (select name from teachers where id = s.teacher_id));
end $$;

create or replace function tm__attempt_for(s students, p_test text) returns tm_attempts
language plpgsql security definer set search_path = public as $$
declare a tm_attempts;
begin
  select * into a from tm_attempts where test_id = p_test and student_id = s.id;
  if a.id is null then raise exception 'You have not started this test.'; end if;
  perform tm__expire(a.id);
  select * into a from tm_attempts where id = a.id;
  return a;
end $$;

-- What the student's screen needs. Questions only while the attempt is live; never answers.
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

create or replace function tm_start(p_token text, p_test text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); t tm_tests; w tm_windows; a tm_attempts; v text; mins int; ord jsonb; ch jsonb;
begin
  select * into t from tm_tests where id = p_test and teacher_id = s.teacher_id;
  if t.id is null then raise exception 'Test not found.'; end if;
  select * into a from tm_attempts where test_id = p_test and student_id = s.id;
  if a.id is not null then return tm_state(p_token, p_test); end if;
  select * into w from tm_windows where test_id = p_test and class_id = s.class_id;
  if not s.is_test and (w.test_id is null or not w.is_open) then raise exception 'This test is not open for your class right now.'; end if;
  v := coalesce((select version from tm_assign where test_id = p_test and student_id = s.id), w.version, 'A');
  mins := coalesce(w.minutes, t.minutes);
  with slots as (
    select coalesce(q.grp, q.sort::text) as slot, array_agg(distinct q.version order by q.version) as vers, min(q.sort) as first_sort, min(q.part) as part
      from tm_questions q where q.test_id = p_test group by 1),
  pick as (
    select slot, first_sort, part,
      case when v = 'mix' then vers[1 + floor(random() * array_length(vers, 1))::int]
           when v = any(vers) then v else 'A' end as ver,
      case when t.shuffle_questions and not exists (select 1 from tm_questions q2 where q2.test_id = p_test and q2.part = slots.part and q2.kind = 'frq')
           then random() else first_sort end as k     -- free-response sections stay in order
      from slots)
  select jsonb_agg(q.id order by p.part, p.k, q.sort) into ord
    from pick p join tm_questions q on q.test_id = p_test and coalesce(q.grp, q.sort::text) = p.slot and q.version = p.ver;
  if ord is null then raise exception 'This test has no questions yet.'; end if;
  select coalesce(jsonb_object_agg(q.id, (select jsonb_agg(c->'id' order by case when t.shuffle_choices and not q.fixed_choices then random() else o end)
                                          from jsonb_array_elements(q.choices) with ordinality as e(c, o))), '{}')
    into ch from tm_questions q where q.test_id = p_test and q.kind = 'mc' and ord ? q.id;
  insert into tm_attempts(test_id, student_id, class_id, version, deadline, qorder)
  values (p_test, s.id, s.class_id, v, now() + make_interval(mins => mins), jsonb_build_object('q', ord, 'c', ch))
  returning * into a;
  perform tm__log(a.id, 'start', null);
  return tm_state(p_token, p_test);
end $$;

create or replace function tm_answer(p_token text, p_test text, p_q text, p_value text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts; k text; j jsonb;
begin
  a := tm__attempt_for(s, p_test);
  if a.status = 'submitted' then raise exception 'SUBMITTED'; end if;
  if a.status = 'paused' then raise exception 'PAUSED'; end if;
  if not (a.qorder->'q') ? p_q then raise exception 'Unknown question.'; end if;
  if (select part from tm_questions where id = p_q) <> a.part then raise exception 'SECTION_CLOSED'; end if;
  if (select removed from tm_questions where id = p_q) then raise exception 'REMOVED'; end if;
  select kind into k from tm_questions where id = p_q;
  if k = 'frq' then
    if length(coalesce(p_value, '')) > 8000 then raise exception 'Answer too long.'; end if;
    begin j := p_value::jsonb; exception when others then raise exception 'Bad answer format.'; end;
    if jsonb_typeof(j) <> 'object' then raise exception 'Bad answer format.'; end if;
    select coalesce(jsonb_object_agg(key, value), '{}') into j from jsonb_each(j)
     where jsonb_typeof(value) = 'string' and trim(value #>> '{}') <> '';
    update tm_attempts set answers = case when j = '{}'::jsonb then answers - p_q else jsonb_set(answers, array[p_q], j) end,
                           last_seen = now()
     where id = a.id;
    return jsonb_build_object('ok', true);
  end if;
  if length(coalesce(p_value, '')) > 100 then raise exception 'Answer too long.'; end if;
  update tm_attempts set answers = case when nullif(trim(coalesce(p_value, '')), '') is null
                                        then answers - p_q else jsonb_set(answers, array[p_q], to_jsonb(trim(p_value))) end,
                         last_seen = now()
   where id = a.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function tm_event(p_token text, p_test text, p_kind text, p_detail text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts;
begin
  a := tm__attempt_for(s, p_test);
  if a.status = 'submitted' then return jsonb_build_object('status', a.status); end if;
  if p_kind not in ('exit_fullscreen', 'hidden', 'blur', 'return', 'copy', 'paste', 'print', 'offline', 'break', 'break_end') then raise exception 'Unknown event.'; end if;
  perform tm__log(a.id, p_kind, p_detail);
  if p_kind in ('exit_fullscreen', 'hidden') and a.status = 'active' then
    update tm_attempts set status = 'paused', paused_at = now(), pauses = pauses + 1 where id = a.id;
    return jsonb_build_object('status', 'paused');
  end if;
  return jsonb_build_object('status', a.status);
end $$;

create or replace function tm_unlock(p_token text, p_test text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts; w tm_windows;
begin
  a := tm__attempt_for(s, p_test);
  if a.status <> 'paused' then return jsonb_build_object('status', a.status); end if;
  select * into w from tm_windows where test_id = p_test and class_id = a.class_id;
  if w.test_id is null or coalesce(p_code, '') <> w.code then
    perform tm__log(a.id, 'bad_code', null);
    return jsonb_build_object('status', 'paused', 'error', 'That code is not right. Ask your teacher.');   -- returned (not raised) so the attempt is logged
  end if;
  update tm_attempts set status = 'active', paused_at = null where id = a.id;
  perform tm__log(a.id, 'unlock', 'teacher code');
  return jsonb_build_object('status', 'active');
end $$;

create or replace function tm_next_part(p_token text, p_test text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts;
begin
  a := tm__attempt_for(s, p_test);
  if a.status = 'submitted' then raise exception 'SUBMITTED'; end if;
  if a.status = 'paused' then raise exception 'PAUSED'; end if;
  if a.part < tm__parts(a.id) then
    update tm_attempts set part = part + 1, last_seen = now() where id = a.id;
    perform tm__log(a.id, 'next_part', 'Section ' || (a.part + 1));
  end if;
  return tm_state(p_token, p_test);
end $$;

create or replace function tm_submit(p_token text, p_test text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students := _student(p_token); a tm_attempts;
begin
  a := tm__attempt_for(s, p_test);
  if a.status = 'paused' then raise exception 'PAUSED'; end if;
  if a.status <> 'submitted' then
    update tm_attempts set status = 'submitted', submitted_at = now() where id = a.id;
    perform tm__log(a.id, 'submit', null);
  end if;
  return jsonb_build_object('status', 'submitted');
end $$;

-- ---------------------------------------------------------------- teacher side
-- The signed-in teacher's id, if Test mode is turned on for them
create or replace function tm__tid(p_token text) returns int
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  if not t.tests_enabled then raise exception 'Test mode isn''t turned on for your account yet.'; end if;
  return t.id;
end $$;

create or replace function tm__own(p_token text, p_test text) returns tm_tests
language plpgsql security definer set search_path = public as $$
declare x tm_tests;
begin
  select * into x from tm_tests where id = p_test and teacher_id = tm__tid(p_token);
  if x.id is null then raise exception 'Test not found.'; end if;
  return x;
end $$;

create or replace function tm_enabled(p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select (_teacher(p_token)).tests_enabled;
$$;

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

create or replace function tm_teacher_window(p_token text, p_test text, p_class int, p_action text, p_value text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  if not exists (select 1 from classes where id = p_class and teacher_id = x.teacher_id) then raise exception 'Class not found.'; end if;
  insert into tm_windows(test_id, class_id) values (p_test, p_class) on conflict do nothing;
  if p_action = 'open' then update tm_windows set is_open = true, opened_at = now() where test_id = p_test and class_id = p_class;
  elsif p_action = 'close' then update tm_windows set is_open = false where test_id = p_test and class_id = p_class;
  elsif p_action = 'new_code' then update tm_windows set code = lpad((floor(random() * 10000))::int::text, 4, '0') where test_id = p_test and class_id = p_class;
  elsif p_action = 'release' then update tm_windows set released = true, released_at = now() where test_id = p_test and class_id = p_class;
  elsif p_action = 'unrelease' then update tm_windows set released = false where test_id = p_test and class_id = p_class;
  elsif p_action = 'version' then
    if p_value not in ('mix', 'A', 'B') then raise exception 'Version must be mix, A, or B.'; end if;
    update tm_windows set version = p_value where test_id = p_test and class_id = p_class;
  elsif p_action = 'minutes' then update tm_windows set minutes = nullif(p_value, '')::int where test_id = p_test and class_id = p_class;
  elsif p_action = 'end_all' then
    with z as (update tm_attempts set status = 'submitted', submitted_at = now(), auto_submitted = true
                where test_id = p_test and class_id = p_class and status <> 'submitted' returning id)
    insert into tm_events(attempt_id, kind, detail) select id, 'auto_submit', 'teacher ended the test' from z;
    update tm_windows set is_open = false where test_id = p_test and class_id = p_class;
  else raise exception 'Unknown action.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Live proctor view: every student in the class (p_class null = all classes)
create or replace function tm_teacher_live(p_token text, p_test text, p_class int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  perform tm__expire(a.id) from tm_attempts a where a.test_id = p_test and a.status <> 'submitted';
  return jsonb_build_object('now', now(), 'possible', tm__possible(p_test, 'A'), 'students', coalesce((
    select jsonb_agg(jsonb_build_object('id', st.id, 'first', st.first, 'last', st.last, 'section', coalesce(a.class_id, st.class_id), 'is_test', st.is_test,
      'attempt', a.id, 'status', coalesce(a.status, 'not_started'), 'started_at', a.started_at, 'deadline', a.deadline,
      'submitted_at', a.submitted_at, 'auto', a.auto_submitted, 'pauses', a.pauses, 'paused_at', a.paused_at, 'extra_min', a.extra_min,
      'last_seen', a.last_seen, 'part', a.part, 'version', a.version,
      'assigned', (select version from tm_assign g where g.test_id = p_test and g.student_id = st.id), 'parts', case when a.id is not null then tm__parts(a.id) end,
      'answered', case when a.id is not null then (select count(*) from jsonb_object_keys(a.answers) k join tm_questions q on q.id = k and not q.removed) end,
      'total', case when a.id is not null then (select count(*) from jsonb_array_elements_text(a.qorder->'q') k join tm_questions q on q.id = k and not q.removed) end,
      'score', case when a.id is not null then tm__score(a.id) end,
      'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'detail', e.detail) order by e.at), '[]')
                   from tm_events e where e.attempt_id = a.id))
      order by st.last, st.first)
    from students st
    left join tm_attempts a on a.test_id = p_test and a.student_id = st.id
    where st.teacher_id = x.teacher_id and st.active
      and (case when st.is_test then a.id is not null and (p_class is null or a.class_id is not distinct from p_class or a.class_id is null)
                else (p_class is null and st.class_id in (select id from classes where teacher_id = x.teacher_id and active)) or st.class_id = p_class end)), '[]'));
end $$;

-- Give one student a version (A, B) before they start; p_version null = use the class setting
create or replace function tm_teacher_assign(p_token text, p_test text, p_student int, p_version text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  if not exists (select 1 from students where id = p_student and teacher_id = x.teacher_id) then raise exception 'Student not found.'; end if;
  if p_version is null or p_version = '' then
    delete from tm_assign where test_id = p_test and student_id = p_student;
  else
    if p_version not in ('A', 'B') then raise exception 'Version must be A or B.'; end if;
    insert into tm_assign(test_id, student_id, version) values (p_test, p_student, p_version)
      on conflict (test_id, student_id) do update set version = excluded.version;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- The teacher's hidden test student (for "Try it as your test student" with a chosen version)
create or replace function tm_teacher_test_student(p_token text) returns int
language sql stable security definer set search_path = public as $$
  select id from students where teacher_id = tm__tid(p_token) and is_test limit 1;
$$;

create or replace function tm_teacher_attempt(p_token text, p_attempt bigint, p_action text, p_value text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a tm_attempts; x tm_tests; m int;
begin
  select * into a from tm_attempts where id = p_attempt;
  if a.id is null then raise exception 'Attempt not found.'; end if;
  x := tm__own(p_token, a.test_id);
  if p_action = 'unlock' then
    update tm_attempts set status = 'active', paused_at = null where id = a.id and status = 'paused';
    perform tm__log(a.id, 'unlock', 'teacher dashboard');
  elsif p_action = 'add_time' then
    m := greatest(1, least(240, coalesce(nullif(p_value, '')::int, 5)));
    update tm_attempts set extra_min = extra_min + m,
      deadline = greatest(deadline, now()) + make_interval(mins => m) where id = a.id;
    perform tm__log(a.id, 'add_time', m || ' min');
  elsif p_action = 'reopen' then
    m := greatest(1, least(240, coalesce(nullif(p_value, '')::int, 10)));
    update tm_attempts set status = 'active', submitted_at = null, auto_submitted = false, paused_at = null,
      deadline = greatest(deadline, now() + make_interval(mins => m)) where id = a.id;
    perform tm__log(a.id, 'reopen', m || ' min');
  elsif p_action = 'submit' then
    update tm_attempts set status = 'submitted', submitted_at = now(), auto_submitted = true where id = a.id and status <> 'submitted';
    perform tm__log(a.id, 'auto_submit', 'teacher submitted');
  elsif p_action = 'part1' then
    update tm_attempts set part = 1 where id = a.id;
    perform tm__log(a.id, 'back_to_part1', 'teacher dashboard');
  elsif p_action = 'reset' then
    delete from tm_attempts where id = a.id;
  else raise exception 'Unknown action.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Results: questions with the key + every student's answers
create or replace function tm_teacher_results(p_token text, p_test text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  perform tm__expire(a.id) from tm_attempts a where a.test_id = p_test and a.status <> 'submitted';
  return jsonb_build_object(
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'version', q.version, 'sort', q.sort, 'kind', q.kind,
        'context', q.context, 'prompt', q.prompt, 'choices', q.choices, 'answer', q.answer, 'points', q.points, 'suffix', q.suffix,
        'part', q.part, 'label', q.label, 'spec', q.spec, 'grp', q.grp, 'removed', q.removed, 'edited_at', q.edited_at) order by q.part, q.version, q.sort), '[]')
      from tm_questions q where q.test_id = p_test),
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'student_id', st.id, 'first', st.first, 'last', st.last,
        'section', a.class_id, 'version', a.version, 'status', a.status, 'is_test', st.is_test, 'qids', a.qorder->'q',
        'submitted_at', a.submitted_at, 'auto', a.auto_submitted, 'pauses', a.pauses, 'answers', a.answers,
        'score', tm__score(a.id), 'possible', tm__possible_att(a.id), 'pending', tm__pending(a.id),
        'correct', (select coalesce(jsonb_object_agg(q.id, tm__correct(q, a.answers -> q.id)), '{}') from tm_questions q
                     where q.test_id = a.test_id and q.kind = 'numeric' and (a.qorder->'q') ? q.id),
        'grades', (select coalesce(jsonb_object_agg(g.q_id, jsonb_build_object('elements', g.elements, 'points', g.points, 'comment', g.comment, 'at', g.graded_at, 'auto', g.auto)), '{}')
                     from tm_grades g where g.attempt_id = a.id)) order by st.last, st.first), '[]')
      from tm_attempts a join students st on st.id = a.student_id where a.test_id = p_test));
end $$;

create or replace function tm_teacher_key(p_token text, p_q text, p_answer jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q tm_questions; x tm_tests;
begin
  select * into q from tm_questions where id = p_q;
  if q.id is null then raise exception 'Question not found.'; end if;
  x := tm__own(p_token, q.test_id);
  update tm_questions set answer = p_answer, edited_at = now() where id = p_q;
  return jsonb_build_object('ok', true);
end $$;

-- Edit a question from the dashboard. p_changes (JSON text) may hold:
--   prompt, context (applied to every question in the same group/version that shares it), choices [{id, html}] (same ids),
--   points, elements [{id, label, pts}] (free-response rubric lines; points become their total), removed true/false.
create or replace function tm_teacher_edit(p_token text, p_q text, p_changes text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q tm_questions; x tm_tests; c jsonb; v text; el jsonb; ids1 text; ids2 text;
begin
  select * into q from tm_questions where id = p_q;
  if q.id is null then raise exception 'Question not found.'; end if;
  x := tm__own(p_token, q.test_id);
  begin c := p_changes::jsonb; exception when others then raise exception 'Bad changes.'; end;
  for v in select value #>> '{}' from jsonb_each(c) where key in ('prompt', 'context')
           union all select e->>'html' from jsonb_array_elements(case when jsonb_typeof(c->'choices') = 'array' then c->'choices' else '[]' end) e loop
    if v ~* '<\s*(script|iframe|object|embed|form|link|meta|style)\y|javascript:|<[^>]*\son[a-z]+\s*=' then raise exception 'That text has code in it that isn''t allowed.'; end if;
    if length(v) > 400000 then raise exception 'That text is too long.'; end if;
  end loop;
  if c ? 'prompt' then
    if trim(coalesce(c->>'prompt', '')) = '' then raise exception 'The question can''t be blank.'; end if;
    update tm_questions set prompt = c->>'prompt' where id = q.id;
  end if;
  if c ? 'context' then
    update tm_questions set context = nullif(c->>'context', ''), edited_at = now()
     where test_id = q.test_id and version = q.version and coalesce(grp, id) = coalesce(q.grp, q.id) and context is not distinct from q.context;
  end if;
  if c ? 'choices' and q.kind = 'mc' then
    select string_agg(e->>'id', ',' order by e->>'id') into ids1 from jsonb_array_elements(q.choices) e;
    select string_agg(e->>'id', ',' order by e->>'id') into ids2 from jsonb_array_elements(c->'choices') e;
    if ids1 is distinct from ids2 then raise exception 'Choices can be reworded but not added or removed.'; end if;
    if exists (select 1 from jsonb_array_elements(c->'choices') e where trim(coalesce(e->>'html', '')) = '') then raise exception 'A choice can''t be blank.'; end if;
    update tm_questions set choices = (select jsonb_agg(jsonb_build_object('id', o->>'id', 'html', (select e->>'html' from jsonb_array_elements(c->'choices') e where e->>'id' = o->>'id')) order by n)
                                         from jsonb_array_elements(q.choices) with ordinality t(o, n)) where id = q.id;
  end if;
  if c ? 'elements' and q.kind = 'frq' then
    select jsonb_agg(case when e is null then o else o || jsonb_build_object('label', coalesce(nullif(trim(e->>'label'), ''), o->>'label'),
                                                                         'pts', greatest(0, least(20, coalesce((e->>'pts')::numeric, (o->>'pts')::numeric)))) end order by n)
      into el
      from jsonb_array_elements(q.answer->'elements') with ordinality t(o, n)
      left join lateral (select e from jsonb_array_elements(c->'elements') e where e->>'id' = o->>'id') m on true;
    update tm_questions set answer = jsonb_set(answer, '{elements}', el),
                            points = (select coalesce(sum((e->>'pts')::numeric), 0) from jsonb_array_elements(el) e) where id = q.id;
  elsif c ? 'points' then
    if (c->>'points')::numeric <= 0 or (c->>'points')::numeric > 50 then raise exception 'Points must be between 0 and 50.'; end if;
    update tm_questions set points = (c->>'points')::numeric where id = q.id;
  end if;
  if c ? 'removed' then update tm_questions set removed = (c->>'removed')::boolean where id = q.id; end if;
  update tm_questions set edited_at = now() where id = q.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function tm_teacher_grade(p_token text, p_attempt bigint, p_q text, p_elements text, p_points numeric, p_comment text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a tm_attempts; q tm_questions; x tm_tests; el jsonb;
begin
  select * into a from tm_attempts where id = p_attempt;
  if a.id is null then raise exception 'Attempt not found.'; end if;
  x := tm__own(p_token, a.test_id);
  select * into q from tm_questions where id = p_q and test_id = a.test_id and kind = 'frq';
  if q.id is null then raise exception 'Question not found.'; end if;
  if p_points is null then
    delete from tm_grades where attempt_id = a.id and q_id = q.id;
    return jsonb_build_object('ok', true);
  end if;
  if p_points < 0 or p_points > q.points then raise exception 'Points must be between 0 and %.', q.points; end if;
  begin el := coalesce(nullif(p_elements, ''), '{}')::jsonb; exception when others then el := '{}'; end;
  insert into tm_grades(attempt_id, q_id, elements, points, comment, graded_at, auto)
  values (a.id, q.id, el, p_points, nullif(trim(coalesce(p_comment, '')), ''), now(), false)
  on conflict (attempt_id, q_id) do update set elements = excluded.elements, points = excluded.points,
    comment = excluded.comment, graded_at = now(), auto = false;
  return jsonb_build_object('ok', true, 'score', tm__score(a.id), 'pending', tm__pending(a.id));
end $$;

-- Save the checker's scores for answers it is sure about, in one call. p_save = [{a, q, el, pts}], p_clear = [{a, q}].
-- Only touches automatic grades: anything the teacher scored stays as it is.
drop function if exists tm_teacher_autograde(text, text, text, text);
create or replace function tm_teacher_autograde(p_token text, p_test text, p_save text, p_clear text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test); rows jsonb; r jsonb; d jsonb; q tm_questions; n int := 0;
begin
  begin rows := coalesce(nullif(p_save, ''), '[]')::jsonb; d := coalesce(nullif(p_clear, ''), '[]')::jsonb; exception when others then raise exception 'Bad data.'; end;
  delete from tm_grades g using jsonb_array_elements(d) e
   where g.auto and g.attempt_id = (e->>'a')::bigint and g.q_id = e->>'q'
     and exists (select 1 from tm_attempts a where a.id = g.attempt_id and a.test_id = p_test);
  for r in select * from jsonb_array_elements(rows) loop
    select * into q from tm_questions where id = r->>'q' and test_id = p_test and kind = 'frq';
    continue when q.id is null or not exists (select 1 from tm_attempts a where a.id = (r->>'a')::bigint and a.test_id = p_test and a.status = 'submitted');
    insert into tm_grades(attempt_id, q_id, elements, points, graded_at, auto)
    values ((r->>'a')::bigint, q.id, coalesce(r->'el', '{}'), greatest(0, least(q.points, (r->>'pts')::numeric)), now(), true)
    on conflict (attempt_id, q_id) do update set elements = excluded.elements, points = excluded.points, graded_at = now()
      where tm_grades.auto;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'saved', n);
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

revoke all on function tm__num(text), tm__correct(tm_questions, jsonb), tm__score(bigint), tm__possible(text, text), tm__expire(bigint),
  tm__log(bigint, text, text), tm__attempt_for(students, text), tm__own(text, text), tm__tid(text), tm__possible_att(bigint), tm__pending(bigint), tm__parts(bigint)
  from public, anon, authenticated;
grant execute on function tm_student_home(text) to anon, authenticated;
grant execute on function tm_state(text, text) to anon, authenticated;
grant execute on function tm_start(text, text) to anon, authenticated;
grant execute on function tm_answer(text, text, text, text) to anon, authenticated;
grant execute on function tm_event(text, text, text, text) to anon, authenticated;
grant execute on function tm_unlock(text, text, text) to anon, authenticated;
grant execute on function tm_submit(text, text) to anon, authenticated;
grant execute on function tm_next_part(text, text) to anon, authenticated;
grant execute on function tm_enabled(text) to anon, authenticated;
grant execute on function tm_teacher_tests(text) to anon, authenticated;
grant execute on function tm_teacher_window(text, text, int, text, text) to anon, authenticated;
grant execute on function tm_teacher_live(text, text, int) to anon, authenticated;
grant execute on function tm_teacher_attempt(text, bigint, text, text) to anon, authenticated;
grant execute on function tm_teacher_assign(text, text, int, text) to anon, authenticated;
grant execute on function tm_teacher_test_student(text) to anon, authenticated;
grant execute on function tm_teacher_results(text, text) to anon, authenticated;
grant execute on function tm_teacher_key(text, text, jsonb) to anon, authenticated;
grant execute on function tm_teacher_edit(text, text, text) to anon, authenticated;
grant execute on function tm_teacher_grade(text, bigint, text, text, numeric, text) to anon, authenticated;
grant execute on function tm_teacher_autograde(text, text, text, text) to anon, authenticated;
grant execute on function tm_teacher_settings(text, text, jsonb) to anon, authenticated;
