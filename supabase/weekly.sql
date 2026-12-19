-- =====================================================================
-- Math 1 EOC Review · homework groups (weekly homework + EOC Review)
-- Adds a group to every homework assignment and an on/off switch per group
-- (Admin tab → Homework groups). A group that is OFF is hidden from students
-- and from teachers' Homework, Progress, Standards and Family pages; the Test
-- Student preview still sees it. Existing EOC nights go in the "EOC Review" group, ON.
-- Weekly homework (the spring plan) goes in the "Weekly Homework" group, OFF.
--
-- Run AFTER schema.sql, progress.sql and warmups.sql (and again if you ever
-- re-run any of those). Safe to re-run. No questions, keys, or student data here.
-- =====================================================================

create table if not exists asg_groups (
  grp text primary key,
  title text not null,
  sort int not null,
  visible boolean not null default false
);
alter table asg_groups enable row level security;
revoke all on asg_groups from anon, authenticated;
insert into asg_groups (grp, title, sort, visible) values
  ('weekly', 'Weekly Homework', 1, false),
  ('eoc', 'EOC Review Homework', 2, true)
on conflict (grp) do nothing;

alter table assignments add column if not exists grp text not null default 'eoc';

-- Is this group showing? p_all = the Test Student preview, which sees everything.
create or replace function _shown(p_grp text, p_all boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select p_all or coalesce((select visible from asg_groups where grp = p_grp), true) $$;

create or replace function hw_my_assignments(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s students := _student(p_token); out jsonb := '[]'; a assignments; d record; pts record;
  sc numeric; done int; total int;
begin
  for a in select * from assignments where _shown(grp, s.is_test) order by sort loop
    select * into d from _dates(s, a.id);
    with x as (
      select pp.problem_id, sum(pp.points * coalesce(_pct(st.correct, st.done, st.wrong, st.hint_tier, st.late_days), 0) / 100) psc,
             bool_and(coalesce(st.done, false)) pdone
        from _part_points(a.id) pp left join states st on st.part_id = pp.part_id and st.student_id = s.id
       group by pp.problem_id)
    select coalesce(sum(psc), 0), count(*) filter (where pdone), count(*) into sc, done, total from x;
    out := out || jsonb_build_object('id', a.id, 'title', a.title, 'sort', a.sort, 'grp', a.grp, 'hidden', not _shown(a.grp, false), 'status', _status(s, a.id),
      'opens', d.opens, 'due', d.due, 'closes', d.closes, 'score', round(sc, 2), 'done', done, 'parts', total,
      'sets', (select jsonb_agg(jsonb_build_object('id', h.id, 'title', h.title, 'calc', h.calc) order by array_position(a.set_ids, h.id))
                 from hw_sets h where h.id = any(a.set_ids)));
  end loop;
  return jsonb_build_object('name', s.first || ' ' || s.last, 'is_test', s.is_test,
    'teacher', (select name from teachers where id = s.teacher_id), 'scoring', _scoring(), 'assignments', out,
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('grp', grp, 'title', title, 'sort', sort, 'visible', visible) order by sort), '[]') from asg_groups));
end $$;

create or replace function hw_assignment(p_token text, p_assignment text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s students := _student(p_token); a assignments; st text; d record; closed boolean;
  sections jsonb := '[]'; sid int; probs jsonb; total numeric := 0;
begin
  select * into a from assignments where id = p_assignment;
  if a.id is null or not _shown(a.grp, s.is_test) then perform _err('Assignment not found.'); end if;
  st := _status(s, a.id);
  if st = 'upcoming' then perform _err('This homework is not open yet.'); end if;
  closed := st = 'closed';
  select * into d from _dates(s, a.id);
  foreach sid in array a.set_ids loop
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'n', p.n, 'title', p.title, 'stem', p.stem, 'topic', p.topic, 'std', p.std,
             'parts', (select jsonb_agg(_part_json(s, pa, pp.points, closed) order by pa.ord)
                         from parts pa join _part_points(a.id) pp on pp.part_id = pa.id where pa.problem_id = p.id))
             order by p.n), '[]')
      into probs from problems p where p.set_id = sid and p.active;
    sections := sections || jsonb_build_object('set', (select jsonb_build_object('id', id, 'title', title, 'calc', calc) from hw_sets where id = sid), 'problems', probs);
  end loop;
  select coalesce(sum(pp.points * _pct(x.correct, x.done, x.wrong, x.hint_tier, x.late_days) / 100), 0) into total
    from _part_points(a.id) pp join states x on x.part_id = pp.part_id and x.student_id = s.id;
  return jsonb_build_object('id', a.id, 'title', a.title, 'status', st, 'opens', d.opens, 'due', d.due, 'closes', d.closes,
    'score', round(total, 2), 'scoring', _scoring(), 'sections', sections, 'is_test', s.is_test);
end $$;

create or replace function _part_context(s students, p_part text, out pa parts, out aid text, out pts numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  select * into pa from parts where id = p_part;
  if pa.id is null then perform _err('Question not found.'); end if;
  -- the assignment this student is working in that contains the part's set
  select a.id into aid from assignments a join problems p on p.set_id = any(a.set_ids)
   where p.id = pa.problem_id and p.active and _shown(a.grp, s.is_test) order by a.sort limit 1;
  if aid is null then perform _err('This question has been turned off by your teacher.'); end if;
  select pp.points into pts from _part_points(aid) pp where pp.part_id = pa.id;
end $$;

create or replace function t_data(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  return jsonb_build_object(
    'me', jsonb_build_object('id', t.id, 'name', t.name, 'email', t.email, 'is_admin', t.is_admin),
    'scoring', _scoring(),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'active', active) order by name), '[]') from classes where teacher_id = t.id),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'class_id', class_id, 'first', first, 'last', last, 'pin', pin,
                    'active', active, 'locked', locked_until > now()) order by last, first), '[]') from students where teacher_id = t.id and not is_test),
    'sets', (select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'calc', calc) order by id) from hw_sets),
    'assignments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'sort', a.sort, 'grp', a.grp, 'set_ids', a.set_ids,
                       'opens', coalesce(sc.opens, a.opens), 'due', coalesce(sc.due, a.due), 'closes', coalesce(sc.closes, a.closes),
                       'default', jsonb_build_object('opens', a.opens, 'due', a.due, 'closes', a.closes),
                       'parts', (select jsonb_agg(jsonb_build_object('id', pp.part_id, 'problem', pp.problem_id, 'set', pp.set_id, 'points', pp.points,
                                    'label', pa.label, 'n', p.n, 'topic', p.topic, 'std', p.std) order by array_position(a.set_ids, p.set_id), p.n, pa.ord)
                                  from _part_points(a.id) pp join parts pa on pa.id = pp.part_id join problems p on p.id = pp.problem_id))
                     order by a.sort), '[]')
                    from assignments a left join schedules sc on sc.assignment_id = a.id and sc.teacher_id = t.id where _shown(a.grp, false)),
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('grp', g.grp, 'title', g.title, 'sort', g.sort, 'visible', g.visible,
                 'count', (select count(*) from assignments a where a.grp = g.grp)) order by g.sort), '[]') from asg_groups g),
    -- hidden assignments: only the admin gets them, for setting department default dates before a group is switched on
    'hidden_assignments', case when t.is_admin then (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'sort', a.sort, 'grp', a.grp,
                 'set_ids', a.set_ids, 'opens', a.opens, 'due', a.due, 'closes', a.closes) order by a.sort), '[]') from assignments a where not _shown(a.grp, false)) else '[]'::jsonb end,
    'states', (select coalesce(jsonb_agg(jsonb_build_object('s', x.student_id, 'p', x.part_id, 'wrong', x.wrong, 'hint', x.hint_tier,
                  'done', x.done, 'correct', x.correct, 'late', x.late_days, 'at', x.finished_at,
                  'pct', _pct(x.correct, x.done, x.wrong, x.hint_tier, x.late_days))), '[]')
                 from states x join students s on s.id = x.student_id where s.teacher_id = t.id and not s.is_test),
    'extensions', (select coalesce(jsonb_agg(jsonb_build_object('s', e.student_id, 'a', e.assignment_id, 'due', e.due, 'closes', e.closes)), '[]')
                     from ext_dates e join students s on s.id = e.student_id where s.teacher_id = t.id),
    'no_school', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'note', note) order by day), '[]') from no_school));
end $$;

create or replace function hw_progress(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s students := _student(p_token);
begin
  return jsonb_build_object(
    'nights', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'raw', round(coalesce(x.raw, 0), 2), 'started', coalesce(x.started, false)) order by a.sort), '[]')
                 from assignments a
                 left join lateral (
                   select coalesce(sum(pp.points * _pct(st.correct, st.done, st.wrong, st.hint_tier, 0) / 100) filter (where st.part_id is not null and st.done), 0) as raw,
                          count(st.part_id) > 0 as started
                     from _part_points(a.id) pp
                     left join states st on st.part_id = pp.part_id and st.student_id = s.id) x on true
                where _shown(a.grp, s.is_test)),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('topic', t.topic, 'tried', t.tried, 'first', t.first)), '[]')
                 from (select p.topic, count(*) as tried,
                              count(*) filter (where st.correct and st.wrong = 0 and st.hint_tier = 0) as first
                         from states st join parts pa on pa.id = st.part_id join problems p on p.id = pa.problem_id
                        where st.student_id = s.id and st.done and p.active
                        group by p.topic) t));
end $$;

create or replace function t_warm_candidates(p_token text, p_class int, p_assignment text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token); aid text; res jsonb;
begin
  perform _own_class(t, p_class);
  aid := p_assignment;
  if aid is null then   -- default: last night's homework = the latest night already due for this teacher
    select a.id into aid from assignments a left join schedules sc on sc.assignment_id = a.id and sc.teacher_id = t.id
     where coalesce(sc.due, a.due) <= now() and _shown(a.grp, false) order by a.sort desc limit 1;
  end if;
  if aid is null then   -- nothing due yet: the latest night this class has worked on
    select a.id into aid from assignments a
     where exists (select 1 from states st join students s on s.id = st.student_id and s.class_id = p_class and not s.is_test
                   join parts pa on pa.id = st.part_id join problems p on p.id = pa.problem_id where p.set_id = any(a.set_ids))
       and _shown(a.grp, false)
     order by a.sort desc limit 1;
  end if;
  if aid is null then select id into aid from assignments where _shown(grp, false) order by sort limit 1; end if;
  with kids as (select id from students where class_id = p_class and active and not is_test),
  probs as (select p.id, p.n, h.title, p.topic, p.std from assignments a join problems p on p.set_id = any(a.set_ids) and p.active
              join hw_sets h on h.id = p.set_id where a.id = aid),
  per as (select pr.id, k.id sid, _hw_first(k.id, pr.id) ft from probs pr cross join kids k)
  select jsonb_build_object(
    'assignment', aid,
    'nights', (select jsonb_agg(jsonb_build_object('id', id, 'title', title) order by sort) from assignments where _shown(grp, false)),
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

-- Admin: switch a group on or off for students and teachers.
create or replace function a_group_set(p_token text, p_grp text, p_visible boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _admin(p_token);
begin
  update asg_groups set visible = p_visible where grp = p_grp;
  if not found then perform _err('Unknown homework group.'); end if;
end $$;

-- Admin: department default dates for any assignment, shown or hidden.
create or replace function a_defaults(p_token text, p_rows jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t teachers := _admin(p_token); r jsonb;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    if (r->>'due')::timestamptz < (r->>'opens')::timestamptz or (r->>'closes')::timestamptz < (r->>'due')::timestamptz then
      perform _err('For each assignment: opens ≤ due ≤ closes.');
    end if;
    update assignments set opens = (r->>'opens')::timestamptz, due = (r->>'due')::timestamptz, closes = (r->>'closes')::timestamptz where id = r->>'a';
  end loop;
end $$;

do $$ begin
  revoke all on function _shown(text, boolean) from public, anon, authenticated;
  revoke all on function _part_context(students, text) from public, anon, authenticated;
  revoke all on function a_group_set(text, text, boolean) from public;
  grant execute on function a_group_set(text, text, boolean) to anon, authenticated;
  revoke all on function a_defaults(text, jsonb) from public;
  grant execute on function a_defaults(text, jsonb) to anon, authenticated;
end $$;
