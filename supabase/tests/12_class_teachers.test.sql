-- Class teachers: who may assign them, and exactly what a class teacher (and everyone else) can see. Rolled back.
begin;
create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  if uid is null then execute 'set local role anon'; else execute 'set local role authenticated'; end if;
end $$;
create or replace function pg_temp.expect_error(sql text, fragment text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'expected error containing "%" but statement succeeded: %', fragment, sql;
exception when others then
  if position(fragment in sqlerrm) = 0 then raise exception 'expected error containing "%" but got "%"', fragment, sqlerrm; end if;
end $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;

do $$
declare
  sch uuid := (select id from public.schools limit 1);
  elem uuid := (select id from public.sections where code = 'ELEM');
  col uuid := (select id from public.sections where code <> 'ELEM' order by sort limit 1);
  y4 uuid := (select id from public.years where section_id = elem and level = 4);
  bio uuid := (select id from public.subjects where section_id = elem and name = 'Basic Science');
  mth uuid := (select id from public.subjects where section_id = elem and name = 'Mathematics');
  cur uuid := (select id from public.academic_sessions where is_current);
  term uuid := (select id from public.terms where is_current);
  term2 uuid := (select id from public.terms where session_id = (select id from public.academic_sessions where is_current) and ordinal = 2);
  hod uuid := gen_random_uuid(); hod2 uuid := gen_random_uuid(); ct uuid := gen_random_uuid();
  bioT uuid := gen_random_uuid(); mthT uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  cls uuid; s1 uuid; s2 uuid; a_bio uuid; a_mth uuid; a_old uuid; w1 uuid; w2 uuid; w3 uuid; old_s uuid;
begin
  insert into auth.users (id, email) values (hod, 'h12@lps.test'), (hod2, 'h12b@lps.test'), (ct, 'c12@lps.test'), (bioT, 'b12@lps.test'), (mthT, 'm12@lps.test'), (other, 'o12@lps.test');
  insert into public.staff (id, school_id, email, full_name, role) values
    (hod, sch, 'h12@lps.test', 'HOD', 'admin'), (hod2, sch, 'h12b@lps.test', 'College HOD', 'admin'),
    (ct, sch, 'c12@lps.test', 'Class Teacher', 'teacher'), (bioT, sch, 'b12@lps.test', 'Science Teacher', 'teacher'),
    (mthT, sch, 'm12@lps.test', 'Maths Teacher', 'teacher'), (other, sch, 'o12@lps.test', 'Unrelated Teacher', 'teacher');
  insert into public.admin_sections values (hod, elem), (hod2, col);
  insert into public.staff_permissions (staff_id, permission) values (hod, 'teachers.manage'), (hod2, 'teachers.manage');
  insert into public.classes (year_id, name) values (y4, 'Year 4 CT') returning id into cls;
  insert into public.teaching_assignments (teacher_id, subject_id, class_id, session_id, status) values
    (bioT, bio, cls, cur, 'approved'), (mthT, mth, cls, cur, 'approved');
  insert into public.students (school_id, admission_no, first_name, last_name, class_id) values (sch, 'CT/1', 'Ada', 'One', cls) returning id into s1;
  insert into public.students (school_id, admission_no, first_name, last_name, class_id) values (sch, 'CT/2', 'Bola', 'Two', cls) returning id into s2;
  insert into public.assessments (subject_id, year_id, term_id, title, type, question_count, duration_minutes, created_by, status, paper)
    values (bio, y4, term, 'Science test', 'test', 1, 20, bioT, 'approved', '{"questions":[{"id":"x","answer":"A"}]}') returning id into a_bio;
  insert into public.assessments (subject_id, year_id, term_id, title, type, question_count, duration_minutes, created_by, status, paper)
    values (mth, y4, term, 'Maths test', 'test', 1, 20, mthT, 'approved', '{"questions":[{"id":"y","answer":"B"}]}') returning id into a_mth;
  insert into public.assessments (subject_id, year_id, term_id, title, type, question_count, duration_minutes, created_by, status, paper)
    values (bio, y4, term2, 'Science test, second term', 'test', 1, 20, bioT, 'approved', '{"questions":[]}') returning id into a_old;
  insert into public.exam_windows (assessment_id, class_id, starts_at, ends_at, status) values (a_bio, cls, now() - interval '3 hours', now() - interval '2 hours', 'closed') returning id into w1;
  insert into public.exam_windows (assessment_id, class_id, starts_at, ends_at, status) values (a_mth, cls, now() - interval '3 hours', now() - interval '2 hours', 'closed') returning id into w2;
  insert into public.exam_windows (assessment_id, class_id, starts_at, ends_at, status) values (a_old, cls, now() - interval '3 hours', now() - interval '2 hours', 'closed') returning id into w3;
  insert into public.attempts (window_id, assessment_id, student_id, class_id, status, question_order, deadline, submitted_at, total_questions, score, max_score)
    values (w1, a_bio, s1, cls, 'submitted', '[]', now(), now(), 1, 8, 10), (w1, a_bio, s2, cls, 'submitted', '[]', now(), now(), 1, 6, 10),
           (w2, a_mth, s1, cls, 'submitted', '[]', now(), now(), 1, 9, 10), (w3, a_old, s1, cls, 'submitted', '[]', now(), now(), 1, 5, 10);
  -- a session that is not the current one
  insert into public.academic_sessions (school_id, name) values (sch, '2024/2025 (test)') returning id into old_s;
  insert into ids values ('hod', hod), ('hod2', hod2), ('ct', ct), ('bioT', bioT), ('mthT', mthT), ('other', other), ('cls', cls),
    ('term', term), ('cur', cur), ('old_s', old_s), ('a_mth', a_mth), ('s1', s1);
end $$;
grant all on all tables in schema public to anon; -- the test table access only; real anon rights are tested below

-- ---- Assigning: the Head of Section with the permission, for their own section only.
select pg_temp.act_as((select v from ids where k = 'hod'));
insert into public.class_teachers (class_id, teacher_id, session_id, assigned_by)
  values ((select v from ids where k = 'cls'), (select v from ids where k = 'ct'), (select v from ids where k = 'cur'), (select v from ids where k = 'hod'));
select pg_temp.expect_error($q$ insert into public.class_teachers (class_id, teacher_id, session_id)
  values ((select v from ids where k = 'cls'), (select v from ids where k = 'ct'), (select v from ids where k = 'cur')) $q$, 'duplicate key');
select pg_temp.act_as((select v from ids where k = 'hod2'));  -- a Head of Section from another section
select pg_temp.expect_error($q$ insert into public.class_teachers (class_id, teacher_id, session_id)
  values ((select v from ids where k = 'cls'), (select v from ids where k = 'other'), (select v from ids where k = 'cur')) $q$, 'row-level security');
select pg_temp.act_as((select v from ids where k = 'ct'));    -- a teacher cannot make themselves anything
select pg_temp.expect_error($q$ insert into public.class_teachers (class_id, teacher_id, session_id)
  values ((select v from ids where k = 'cls'), (select v from ids where k = 'other'), (select v from ids where k = 'cur')) $q$, 'row-level security');
do $$ begin
  if (select count(*) from public.class_teachers) <> 1 then raise exception 'every staff member should be able to see who the class teachers are'; end if;
  delete from public.class_teachers;  -- not allowed to remove either: no rows deleted
  if (select count(*) from public.class_teachers) <> 1 then raise exception 'a teacher removed a class teacher'; end if;
end $$;

-- ---- What the class teacher sees: every subject, scores only.
select pg_temp.act_as((select v from ids where k = 'ct'));
do $$
declare r jsonb := public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term'));
begin
  if jsonb_array_length(r) <> 3 then raise exception 'class teacher should see all 3 results in this term (both subjects), saw %', jsonb_array_length(r); end if;
  if (select count(distinct e -> 'assessment' ->> 'subject_id') from jsonb_array_elements(r) e) <> 2 then raise exception 'should see both subjects'; end if;
  if r::text ~ '"paper"' or r::text ~ '"answer"' or r::text ~ '"questions"' then raise exception 'the results leaked a paper or answer key'; end if;
  -- the other term's result is not in this term's list
  if r::text like '%second term%' then raise exception 'wrong term included'; end if;
  -- the class teacher can read the class's students, but not other teachers' test papers
  if (select count(*) from public.students where class_id = (select v from ids where k = 'cls')) <> 2 then raise exception 'class teacher should see the 2 students'; end if;
  if (select count(*) from public.assessments where id = (select v from ids where k = 'a_mth')) <> 0 then raise exception 'class teacher can read another teacher''s test paper'; end if;
  if (select count(*) from public.attempts where assessment_id = (select v from ids where k = 'a_mth')) <> 0 then raise exception 'class teacher can read raw attempts'; end if;
end $$;

-- ---- A subject teacher is unchanged: only their own subject.
select pg_temp.act_as((select v from ids where k = 'bioT'));
do $$
declare r jsonb := public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term'));
begin
  if jsonb_array_length(r) <> 2 then raise exception 'science teacher should see only the 2 science results, saw %', jsonb_array_length(r); end if;
  if exists (select 1 from jsonb_array_elements(r) e where e -> 'assessment' ->> 'title' = 'Maths test') then raise exception 'science teacher saw maths'; end if;
end $$;
select pg_temp.act_as((select v from ids where k = 'mthT'));
do $$ begin
  if jsonb_array_length(public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term'))) <> 1 then raise exception 'maths teacher should see only maths'; end if;
end $$;

-- ---- The Head of Section sees everything; an unrelated teacher sees nothing.
select pg_temp.act_as((select v from ids where k = 'hod'));
do $$ begin
  if jsonb_array_length(public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term'))) <> 3 then raise exception 'HOD should see all'; end if;
end $$;
select pg_temp.act_as((select v from ids where k = 'other'));
do $$ begin
  if jsonb_array_length(public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term'))) <> 0 then raise exception 'an unrelated teacher saw results'; end if;
  if public.can_view_class_results((select v from ids where k = 'cls')) then raise exception 'unrelated teacher can view the class'; end if;
  if (select count(*) from public.students where class_id = (select v from ids where k = 'cls')) <> 0 then raise exception 'unrelated teacher saw students'; end if;
end $$;
select pg_temp.act_as((select v from ids where k = 'hod2'));   -- another section's Head of Section
do $$ begin
  if jsonb_array_length(public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term'))) <> 0 then raise exception 'another section''s head saw results'; end if;
end $$;

-- ---- Only the current session counts: last year's assignment gives nothing.
select pg_temp.act_as((select v from ids where k = 'hod'));
insert into public.class_teachers (class_id, teacher_id, session_id) values ((select v from ids where k = 'cls'), (select v from ids where k = 'other'), (select v from ids where k = 'old_s'));
select pg_temp.act_as((select v from ids where k = 'other'));
do $$ begin
  if public.is_class_teacher((select v from ids where k = 'cls')) then raise exception 'an old-session assignment still counts'; end if;
end $$;

-- ---- Signed-out callers get nothing at all.
select pg_temp.act_as(null);
select pg_temp.expect_error($q$ select public.class_results((select v from ids where k = 'cls'), (select v from ids where k = 'term')) $q$, 'permission denied');
rollback;
