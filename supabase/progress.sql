-- =====================================================================
-- Math 1 EOC Review · student progress dashboard (Homework tab)
-- For each night: the score BEFORE late deductions (a night counts as done at 70+, so work made up late
-- still turns green; the gradebook keeps the late penalty) and whether the student has started it.
-- Also first-try accuracy by topic, for the "strongest / needs work" card.
-- Paste into Supabase -> SQL Editor -> Run. Safe to re-run. No questions, keys, or student data in this file.
-- =====================================================================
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
                     left join states st on st.part_id = pp.part_id and st.student_id = s.id) x on true),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('topic', t.topic, 'tried', t.tried, 'first', t.first)), '[]')
                 from (select p.topic, count(*) as tried,
                              count(*) filter (where st.correct and st.wrong = 0 and st.hint_tier = 0) as first
                         from states st join parts pa on pa.id = st.part_id join problems p on p.id = pa.problem_id
                        where st.student_id = s.id and st.done and p.active
                        group by p.topic) t));
end $$;
grant execute on function hw_progress(text) to anon, authenticated;
