-- =====================================================================
-- Math 1 EOC Review · Family updates (Homework → Family updates on the teacher dashboard)
-- Parent/guardian emails, kept per student and visible only to that student's teacher.
-- The teacher's own Outlook sends every email; this only stores contacts and when each family was last updated.
-- Paste into Supabase -> SQL Editor -> Run. Safe to re-run. No student data in this file.
-- =====================================================================
create table if not exists family_contacts (
  student_id  int primary key references students(id) on delete cascade,
  emails      text[] not null default '{}',
  updated_at  timestamptz not null default now()
);
create table if not exists family_updates (
  id          bigserial primary key,
  student_id  int not null references students(id) on delete cascade,
  sent_at     timestamptz not null default now(),
  kind        text not null            -- 'on_track' | 'behind'
);
create index if not exists family_updates_student on family_updates(student_id, sent_at desc);
alter table family_contacts enable row level security;
alter table family_updates  enable row level security;
revoke all on family_contacts, family_updates from anon, authenticated;

-- Contacts and the last update for each of the teacher's students
create or replace function t_family(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('s', s.id, 'emails', coalesce(to_jsonb(c.emails), '[]'),
      'last', (select jsonb_build_object('at', u.sent_at, 'kind', u.kind) from family_updates u where u.student_id = s.id order by u.sent_at desc limit 1)))
    from students s left join family_contacts c on c.student_id = s.id
   where s.teacher_id = t.id and not s.is_test), '[]');
end $$;

-- Save emails for several students at once: p_rows = [{s: student id, emails: ["a@x.org", ...]}] (an empty list removes them)
create or replace function t_family_save(p_token text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t teachers := _teacher(p_token); r jsonb; em text[]; n int := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Bad data.'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    continue when not exists (select 1 from students where id = (r->>'s')::int and teacher_id = t.id);
    select coalesce(array_agg(distinct lower(trim(e))), '{}') into em
      from jsonb_array_elements_text(coalesce(r->'emails', '[]')) e
     where trim(e) ~* '^[^@\s<>",;]+@[^@\s<>",;]+\.[a-z]{2,}$';
    if cardinality(em) = 0 then
      delete from family_contacts where student_id = (r->>'s')::int;
    else
      insert into family_contacts(student_id, emails, updated_at) values ((r->>'s')::int, em, now())
        on conflict (student_id) do update set emails = excluded.emails, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'saved', n);
end $$;

-- Record that an update was opened in Outlook for these students
create or replace function t_family_sent(p_token text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t teachers := _teacher(p_token);
begin
  insert into family_updates(student_id, kind)
  select (r->>'s')::int, coalesce(r->>'kind', 'update') from jsonb_array_elements(p_rows) r
   where exists (select 1 from students where id = (r->>'s')::int and teacher_id = t.id);
  return jsonb_build_object('ok', true);
end $$;

grant execute on function t_family(text) to anon, authenticated;
grant execute on function t_family_save(text, jsonb) to anon, authenticated;
grant execute on function t_family_sent(text, jsonb) to anon, authenticated;
