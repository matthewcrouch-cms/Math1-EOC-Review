# Math 1 EOC Review

Nightly EOC review homework for NC Math 1 with built-in topic review, for the whole math department.

- **Students:** `index.html` — pick teacher → class → name → 4-digit PIN. Each night has a no-calculator set (Desmos locked) and a calculator set (pop-up Desmos), hints, instant feedback, and free 📘 review topics.
- **Teachers:** `teacher.html` — gradebook, insights (incl. topic mastery), classes & PINs, per-teacher due dates, Canvas export, answer key.
- **Admin:** ⚙️ Setup → Admin adds teachers, sets the department scoring rules, default dates, and no-school days. Questions are switched on/off from 📝 Homework → Answer key.

Answer keys live **only in Supabase**, never in this public repo. Grading happens on the server.

## One-time setup

1. **Supabase → New project.** Then **SQL Editor → New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), click **Run**.
2. In a new query, paste **`seed.sql`** (the questions + answer keys; shared privately, not in this repo) and click **Run**.
3. Create your admin account (new query, change the name/email/password first):
   ```sql
   insert into teachers (name, email, pw_hash, is_admin)
   values ('Mr. Crouch', 'you@school.org', extensions.crypt('ChangeMe-2027', extensions.gen_salt('bf')), true);
   ```
4. **Project Settings → API**: copy the Project URL and the publishable key into [`js/config.js`](js/config.js).
5. **GitHub → Settings → Pages**: deploy from branch `main`, folder `/ (root)`.
6. Open `…/teacher.html`, log in, change your password (click your name), add your classes and rosters, then add colleagues on the **Admin** tab.

## Updating questions

Re-running a new `seed.sql` updates question text, hints, and keys in place. It keeps student work, due dates, and on/off switches.
`schema.sql` is safe to re-run too (it never deletes data).

## Homework groups (weekly homework and EOC Review)

[`supabase/weekly.sql`](supabase/weekly.sql) puts every assignment in a group with an on/off switch (**Admin → Homework groups**).
A group that's off is hidden from students and from teachers' Homework, Progress, Standards and Family pages; the Test Student preview still sees it.
The EOC nights are the **EOC Review Homework** group (on). The spring weekly homework is the **Weekly Homework** group (off until the admin switches it on);
its questions and keys come in a private file, like `seed.sql`. Run `weekly.sql` after `schema.sql`, `progress.sql` and `warmups.sql`, and again if you re-run any of them.

## Night plan (department default)

| Night | Assigned | Set |
|---|---|---|
| 1 | Thu 12/10 | HW 3 |
| 2 | Fri 12/11 | HW 4 |
| 3 | Mon 12/14 | HW 5 (no calc) |
| 4 | Tue 12/15 | HW 2 |
| 5 | Wed 12/16 | HW 7 |
| 6 | Thu 12/17 | HW 9 |
| 7 | Fri 12/18 | HW 12 (due Mon 1/4, after break) |
| 8 | Mon 1/4 | HW 13 |
| 9 | Tue 1/5 | HW 1 (no calc) |
| 10 | Wed 1/6 | HW 6 |
| 11 | Thu 1/7 | HW 8 (no calc) |
| 12 | Fri 1/8 | HW 14 |
| 13 | Mon 1/11 | HW 10 (no calc) |
| 14 | Tue 1/12 | HW 11 |

Sets with Unit 8 content (solving quadratic equations: HW 1, 6, 8, 10, 11, 14) are scheduled after winter break.

Each night opens at 7:00 AM and is due the next school day at 7:30 AM; all nights close 1/13/27 at 11:59 PM by default. Each teacher can change their own dates.
