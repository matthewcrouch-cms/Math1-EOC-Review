-- Test mode: "Same score for everyone with this answer" (grading rules). Run AFTER tests.sql. Safe to re-run.
-- When the teacher grades one free-response answer, they can apply that score to every student who typed the same answer
-- (spacing, capital letters and the order of solutions don't matter). The rule is remembered, so later submissions with that
-- answer are scored the same way automatically. Rules live in their own table, so re-running a test's question file keeps them.

create table if not exists tm_rules (
  q_id        text not null references tm_questions(id) on delete cascade,
  fp          text not null,              -- the answer, normalized (built by the dashboard)
  el          jsonb not null default '{}', -- points for each rubric line
  pts         numeric not null,
  created_at  timestamptz not null default now(),
  primary key (q_id, fp)
);
alter table tm_rules enable row level security;
revoke all on tm_rules from anon, authenticated;

-- every rule for a test
create or replace function tm_teacher_rules(p_token text, p_test text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x tm_tests := tm__own(p_token, p_test);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('q', r.q_id, 'fp', r.fp, 'el', r.el, 'pts', r.pts) order by r.created_at)
                     from tm_rules r join tm_questions q on q.id = r.q_id where q.test_id = p_test), '[]');
end $$;

-- add or change a rule (p_pts null = remove it). p_el is the rubric lines' points as JSON text.
create or replace function tm_teacher_rule(p_token text, p_q text, p_fp text, p_el text, p_pts numeric) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare q tm_questions; x tm_tests;
begin
  select * into q from tm_questions where id = p_q;
  if q.id is null or q.kind <> 'frq' then raise exception 'Question not found.'; end if;
  x := tm__own(p_token, q.test_id);
  if coalesce(p_fp, '') = '' then raise exception 'There is no answer to match.'; end if;
  if p_pts is null then
    delete from tm_rules where q_id = p_q and fp = p_fp;
  else
    if p_pts < 0 or p_pts > q.points then raise exception 'Points must be between 0 and %.', q.points; end if;
    insert into tm_rules(q_id, fp, el, pts) values (p_q, p_fp, coalesce(nullif(p_el, '')::jsonb, '{}'), p_pts)
      on conflict (q_id, fp) do update set el = excluded.el, pts = excluded.pts, created_at = now();
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function tm_teacher_rules(text, text) from public;
revoke all on function tm_teacher_rule(text, text, text, text, numeric) from public;
grant execute on function tm_teacher_rules(text, text) to anon, authenticated;
grant execute on function tm_teacher_rule(text, text, text, text, numeric) to anon, authenticated;

select 'Same-answer grading is ready' as status;
