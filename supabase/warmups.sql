-- =====================================================================
-- Warm-Ups: each class's most-missed homework questions, retaught, then a
-- "twin" (same skill, new numbers) answered in class. Answers wait for the
-- teacher's reveal. Teachers see who improved, held, slipped, or is still stuck.
-- Safe to re-run. The twins themselves (with answer keys) load from twins.sql.
-- =====================================================================

create table if not exists twins (
  id text primary key,                         -- 'w' || problem id, e.g. wh03-02
  problem_id text not null unique references problems(id) on delete cascade,
  stem text not null,
  topic text,
  std text,
  calc boolean not null default true
);

create table if not exists twin_parts (
  id text primary key,
  twin_id text not null references twins(id) on delete cascade,
  ord int not null,
  label text not null default '',
  prompt text not null default '',
  kind text not null,
  spec jsonb not null default '{}',
  answer jsonb not null,
  answer_display text not null default '',
  explanation text not null default ''
);

create table if not exists warm_sessions (
  id bigserial primary key,
  class_id int not null references classes(id) on delete cascade,
  assignment_id text,
  problem_ids text[] not null,
  phase text not null default 'live',          -- live | revealed | closed
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists warm_sessions_class on warm_sessions(class_id, id desc);

create table if not exists warm_answers (
  session_id bigint not null references warm_sessions(id) on delete cascade,
  student_id int not null references students(id) on delete cascade,
  part_id text not null,
  answer jsonb not null,
  correct boolean not null,
  updated_at timestamptz not null default now(),
  primary key (session_id, student_id, part_id)
);

do $$ declare t text; begin
  foreach t in array array['twins','twin_parts','warm_sessions','warm_answers'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------- helpers ----------------

-- Did this student get the homework problem right on the first try? null = never attempted.
create or replace function _hw_first(p_student int, p_problem text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when count(*) filter (where st.wrong > 0 or st.correct) = 0 then null
              else bool_and(coalesce(st.correct, false) and coalesce(st.wrong, 0) = 0) end
    from parts pa left join states st on st.part_id = pa.id and st.student_id = p_student
   where pa.problem_id = p_problem $$;

-- Did this student get the twin fully right in this session? null = didn't answer every part.
create or replace function _warm_ok(p_session bigint, p_student int, p_problem text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when count(wa.*) < count(tp.*) then null else bool_and(wa.correct) end
    from twins tw join twin_parts tp on tp.twin_id = tw.id
    left join warm_answers wa on wa.session_id = p_session and wa.student_id = p_student and wa.part_id = tp.id
   where tw.problem_id = p_problem $$;

create or replace function _warm_status(hw boolean, w boolean) returns text
language sql immutable as $$
  select case when w is null then 'absent' when hw is null then 'nohw'
              when not hw and w then 'improved' when hw and w then 'held'
              when hw and not w then 'slipped' else 'stuck' end $$;

-- A homework problem as the teacher sees it (with key), for reteaching
create or replace function _hw_problem_json(p_problem text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'n', p.n, 'set', h.title, 'calc', h.calc, 'stem', p.stem, 'topic', p.topic, 'std', p.std,
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'label', pa.label, 'prompt', pa.prompt, 'kind', pa.kind, 'spec', pa.spec,
                 'answer', pa.answer, 'answer_display', pa.answer_display, 'explanation', pa.explanation) order by pa.ord), '[]')
              from parts pa where pa.problem_id = p.id))
    from problems p join hw_sets h on h.id = p.set_id where p.id = p_problem $$;

-- A twin; keys only when p_keys
create or replace function _twin_json(p_problem text, p_keys boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('problem_id', tw.problem_id, 'stem', tw.stem, 'topic', tw.topic, 'std', tw.std, 'calc', tw.calc,
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', tp.id, 'label', tp.label, 'prompt', tp.prompt, 'kind', tp.kind, 'spec', tp.spec)
                 || case when p_keys then jsonb_build_object('answer', tp.answer, 'answer_display', tp.answer_display, 'explanation', tp.explanation) else '{}'::jsonb end
                 order by tp.ord), '[]')
              from twin_parts tp where tp.twin_id = tw.id))
    from twins tw where tw.problem_id = p_problem $$;

-- ---------------- TEACHER ----------------

-- Homework problems for one night, hardest first (lowest share right on the first try)
create or replace function t_warm_candidates(p_token text, p_class int, p_assignment text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token); aid text; res jsonb;
begin
  perform _own_class(t, p_class);
  aid := p_assignment;
  if aid is null then   -- default: last night's homework = the latest night already due for this teacher
    select a.id into aid from assignments a left join schedules sc on sc.assignment_id = a.id and sc.teacher_id = t.id
     where coalesce(sc.due, a.due) <= now() order by a.sort desc limit 1;
  end if;
  if aid is null then   -- nothing due yet: the latest night this class has worked on
    select a.id into aid from assignments a
     where exists (select 1 from states st join students s on s.id = st.student_id and s.class_id = p_class and not s.is_test
                   join parts pa on pa.id = st.part_id join problems p on p.id = pa.problem_id where p.set_id = any(a.set_ids))
     order by a.sort desc limit 1;
  end if;
  if aid is null then select id into aid from assignments order by sort limit 1; end if;
  with kids as (select id from students where class_id = p_class and active and not is_test),
  probs as (select p.id, p.n, h.title, p.topic, p.std from assignments a join problems p on p.set_id = any(a.set_ids) and p.active
              join hw_sets h on h.id = p.set_id where a.id = aid),
  per as (select pr.id, k.id sid, _hw_first(k.id, pr.id) ft from probs pr cross join kids k)
  select jsonb_build_object(
    'assignment', aid,
    'nights', (select jsonb_agg(jsonb_build_object('id', id, 'title', title) order by sort) from assignments),
    'problems', coalesce((select jsonb_agg(x order by (x->>'pct')::numeric nulls last, (x->>'attempted')::int desc, (x->>'n')::int) from (
        select jsonb_build_object('problem_id', pr.id, 'n', pr.n, 'set', pr.title, 'topic', pr.topic, 'std', pr.std,
          'attempted', count(*) filter (where per.ft is not null),
          'first_try', count(*) filter (where per.ft),
          'pct', case when count(*) filter (where per.ft is not null) = 0 then null
                      else round(100.0 * count(*) filter (where per.ft) / count(*) filter (where per.ft is not null)) end,
          'has_twin', exists (select 1 from twins tw where tw.problem_id = pr.id),
          'used', exists (select 1 from warm_sessions ws where ws.class_id = p_class and pr.id = any(ws.problem_ids))) x
        from probs pr join per on per.id = pr.id group by pr.id, pr.n, pr.title, pr.topic, pr.std) q), '[]'))
  into res;
  return res;
end $$;

create or replace function t_warm_start(p_token text, p_class int, p_assignment text, p_problems text[]) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token); pid text;
begin
  perform _own_class(t, p_class);
  if coalesce(array_length(p_problems, 1), 0) not between 1 and 3 then perform _err('Pick 1 to 3 questions.'); end if;
  foreach pid in array p_problems loop
    if not exists (select 1 from twins where problem_id = pid) then perform _err('One of those questions does not have a warm-up version yet.'); end if;
  end loop;
  update warm_sessions set phase = 'closed', updated_at = now() where class_id = p_class and phase <> 'closed';
  insert into warm_sessions (class_id, assignment_id, problem_ids) values (p_class, p_assignment, p_problems);
end $$;

create or replace function t_warm_phase(p_token text, p_class int, p_phase text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  perform _own_class(t, p_class);
  if p_phase not in ('live', 'revealed', 'closed') then perform _err('Bad phase.'); end if;
  update warm_sessions set phase = p_phase, updated_at = now()
   where id = (select id from warm_sessions where class_id = p_class order by id desc limit 1);
end $$;

-- The class's current (or most recent) warm-up, with keys, counts, and the improvement tracker
create or replace function t_warm(p_token text, p_class int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token); ws warm_sessions; kids int;
begin
  perform _own_class(t, p_class);
  select * into ws from warm_sessions where class_id = p_class order by id desc limit 1;
  if ws.id is null or ws.phase = 'closed' then
    return jsonb_build_object('session', null, 'last', case when ws.id is null then null else ws.created_at end);
  end if;
  select count(*) into kids from students where class_id = p_class and active and not is_test;
  return jsonb_build_object('session', jsonb_build_object(
    'id', ws.id, 'phase', ws.phase, 'created_at', ws.created_at, 'rev', extract(epoch from ws.updated_at), 'class_size', kids,
    'submitted', (select count(*) from students s where s.class_id = p_class and s.active and not s.is_test
                    and not exists (select 1 from twins tw join twin_parts tp on tp.twin_id = tw.id where tw.problem_id = any(ws.problem_ids)
                                    and not exists (select 1 from warm_answers wa where wa.session_id = ws.id and wa.student_id = s.id and wa.part_id = tp.id))),
    'problems', (select jsonb_agg(jsonb_build_object('hw', _hw_problem_json(pid), 'twin', _twin_json(pid, true),
        'results', case when ws.phase = 'revealed' then (
          select jsonb_build_object(
            'parts', (select jsonb_agg(jsonb_build_object('id', tp.id,
                        'answered', (select count(*) from warm_answers wa join students s on s.id = wa.student_id and not s.is_test where wa.session_id = ws.id and wa.part_id = tp.id),
                        'correct', (select count(*) from warm_answers wa join students s on s.id = wa.student_id and not s.is_test where wa.session_id = ws.id and wa.part_id = tp.id and wa.correct),
                        'choices', case when tp.kind = 'mc' then (select jsonb_object_agg(a, c) from (select wa.answer #>> '{}' a, count(*) c from warm_answers wa join students s on s.id = wa.student_id and not s.is_test
                                     where wa.session_id = ws.id and wa.part_id = tp.id group by 1) q) end) order by tp.ord)
                      from twins tw join twin_parts tp on tp.twin_id = tw.id where tw.problem_id = pid),
            'students', (select jsonb_agg(jsonb_build_object('name', s.first || ' ' || left(s.last, 1) || '.', 'last', s.last,
                           'status', _warm_status(_hw_first(s.id, pid), _warm_ok(ws.id, s.id, pid))) order by s.last, s.first)
                         from students s where s.class_id = p_class and s.active and not s.is_test))) end)
      order by ord) from unnest(ws.problem_ids) with ordinality u(pid, ord))));
end $$;

-- Every past warm-up for the class, with tracker totals
create or replace function t_warm_history(p_token text, p_class int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  perform _own_class(t, p_class);
  return coalesce((select jsonb_agg(jsonb_build_object('id', ws.id, 'created_at', ws.created_at, 'items',
      (select jsonb_agg(jsonb_build_object('problem_id', pid, 'label', (select h.title || ' #' || p.n from problems p join hw_sets h on h.id = p.set_id where p.id = pid),
          'topic', (select topic from problems where id = pid),
          'counts', (select jsonb_object_agg(st, c) from (select _warm_status(_hw_first(s.id, pid), _warm_ok(ws.id, s.id, pid)) st, count(*) c
                       from students s where s.class_id = p_class and s.active and not s.is_test group by 1) q)) order by ord)
       from unnest(ws.problem_ids) with ordinality u(pid, ord))) order by ws.id desc)
    from warm_sessions ws where ws.class_id = p_class), '[]');
end $$;

-- ---------------- STUDENT ----------------

create or replace function hw_warm(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s students := _student(p_token); cid int := s.class_id; ws warm_sessions;
begin
  if cid is null then select id into cid from classes where teacher_id = s.teacher_id and active order by id limit 1; end if;
  select * into ws from warm_sessions where class_id = cid order by id desc limit 1;
  if ws.id is null or ws.phase = 'closed' then return jsonb_build_object('session', null); end if;
  return jsonb_build_object('session', jsonb_build_object('id', ws.id, 'phase', ws.phase, 'rev', extract(epoch from ws.updated_at),
    'problems', (select jsonb_agg(
        _twin_json(pid, false) || jsonb_build_object('parts', (
          select jsonb_agg(jsonb_build_object('id', tp.id, 'label', tp.label, 'prompt', tp.prompt, 'kind', tp.kind, 'spec', tp.spec,
                   'my_answer', wa.answer)
                 || case when ws.phase = 'revealed' then jsonb_build_object('correct', wa.correct, 'answer_display', tp.answer_display,
                      'explanation', tp.explanation, 'key', case when tp.kind = 'mc' then tp.answer->'accept' when tp.kind = 'multi' then tp.answer->'set' end) else '{}'::jsonb end
                 order by tp.ord)
            from twins tw join twin_parts tp on tp.twin_id = tw.id
            left join warm_answers wa on wa.session_id = ws.id and wa.student_id = s.id and wa.part_id = tp.id
           where tw.problem_id = pid)) order by ord)
      from unnest(ws.problem_ids) with ordinality u(pid, ord))));
end $$;

create or replace function hw_warm_submit(p_token text, p_session bigint, p_part text, p_answer jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s students := _student(p_token); ws warm_sessions; tp twin_parts; g jsonb;
begin
  select * into ws from warm_sessions where id = p_session;
  if ws.id is null or ws.class_id is distinct from coalesce(s.class_id, (select id from classes where teacher_id = s.teacher_id and active order by id limit 1)) then
    perform _err('This warm-up is not for your class.'); end if;
  if ws.phase <> 'live' then perform _err('Answers are locked. Your teacher already revealed this warm-up.'); end if;
  select tp2.* into tp from twin_parts tp2 join twins tw on tw.id = tp2.twin_id where tp2.id = p_part and tw.problem_id = any(ws.problem_ids);
  if tp.id is null then perform _err('That question is not part of this warm-up.'); end if;
  g := _grade(tp.kind, tp.spec, tp.answer, p_answer);
  if g ? 'invalid' then return jsonb_build_object('invalid', g->>'invalid'); end if;
  insert into warm_answers (session_id, student_id, part_id, answer, correct) values (ws.id, s.id, tp.id, p_answer, (g->>'ok')::boolean)
    on conflict (session_id, student_id, part_id) do update set answer = excluded.answer, correct = excluded.correct, updated_at = now();
  return jsonb_build_object('saved', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['_hw_first(int,text)','_warm_ok(bigint,int,text)','_hw_problem_json(text)','_twin_json(text,boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['t_warm_candidates(text,int,text)','t_warm_start(text,int,text,text[])','t_warm_phase(text,int,text)',
    't_warm(text,int)','t_warm_history(text,int)','hw_warm(text)','hw_warm_submit(text,bigint,text,jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
