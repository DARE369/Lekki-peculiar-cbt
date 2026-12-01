-- Class teachers: a teacher can be made the class teacher of a class for the current session, and then sees the
-- results of their whole class across ALL subjects (not just the subjects they teach it).
--
-- ADDITIVE: one new table, new functions, and one existing rule (who can read a class's students) widened to
-- include the class teacher. No existing row is changed. Test papers (and their answer keys) are NOT opened up:
-- class teachers get results through the function below, which returns scores only.

create table public.class_teachers (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  teacher_id uuid not null references public.staff (id) on delete cascade,
  session_id uuid not null references public.academic_sessions (id) on delete cascade,
  assigned_by uuid references public.staff (id) on delete set null,
  assigned_at timestamptz not null default now(),
  unique (class_id, teacher_id, session_id)
);
create index class_teachers_teacher_idx on public.class_teachers (teacher_id, session_id);

alter table public.class_teachers enable row level security;
-- Who the class teachers are is not sensitive: every staff member may see it.
create policy class_teachers_read on public.class_teachers for select to authenticated using (public.is_staff());
-- Heads of Section who can manage teachers assign them, for classes in their own section (super admins anywhere).
create policy class_teachers_write on public.class_teachers for all to authenticated
  using (public.has_perm('teachers.manage') and public.admin_of_section(public.section_of_class(class_id)))
  with check (public.has_perm('teachers.manage') and public.admin_of_section(public.section_of_class(class_id)));
grant select, insert, delete on public.class_teachers to authenticated;

-- Is the signed-in person a class teacher of this class this session?
create or replace function public.is_class_teacher(cls uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.class_teachers ct
    join public.academic_sessions s on s.id = ct.session_id and s.is_current
    where ct.class_id = cls and ct.teacher_id = auth.uid()
  )
$$;

-- Who may open this class's results page at all: its class teacher, its section's Head of Section, or a teacher of it.
create or replace function public.can_view_class_results(cls uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_class_teacher(cls) or public.admin_of_section(public.section_of_class(cls)) or public.teaches_class(cls)
$$;

-- The class teacher can read the students of their class (to list them and download the class results).
drop policy students_read on public.students;
create policy students_read on public.students for select to authenticated
  using (
    school_id = public.my_school_id() and (
      public.admin_of_section(public.section_of_class(class_id))
      or public.teaches_class(class_id)
      or public.is_class_teacher(class_id)
      or public.is_super_admin()
    )
  );

-- The submitted results of one class in one term, as scores only (no test papers or answer keys).
-- A class teacher or Head of Section gets every subject; any other teacher gets only what they could already see.
create or replace function public.class_results(p_class uuid, p_term uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  everything boolean;
begin
  if not public.can_view_class_results(p_class) then
    return '[]'::jsonb;
  end if;
  everything := public.is_class_teacher(p_class) or public.admin_of_section(public.section_of_class(p_class));
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', t.id, 'student_id', t.student_id, 'class_id', t.class_id, 'assessment_id', t.assessment_id,
        'score', t.score, 'max_score', t.max_score, 'correct_count', t.correct_count,
        'answered_count', t.answered_count, 'total_questions', t.total_questions,
        'submitted_at', t.submitted_at, 'is_makeup', t.is_makeup,
        'assessment', jsonb_build_object(
          'id', a.id, 'title', a.title, 'type', a.type, 'subject_id', a.subject_id, 'term_id', a.term_id,
          'sequence_label', a.sequence_label, 'pass_mark', coalesce((a.settings ->> 'pass_mark')::numeric, 50))
      ) order by t.submitted_at)
    from public.attempts t
    join public.assessments a on a.id = t.assessment_id
    where t.class_id = p_class and t.status = 'submitted' and a.term_id = p_term
      and (everything or public.can_view_attempt(t.id))
  ), '[]'::jsonb);
end $$;
grant execute on function public.is_class_teacher(uuid) to authenticated;
grant execute on function public.can_view_class_results(uuid) to authenticated;
grant execute on function public.class_results(uuid, uuid) to authenticated;

-- Signed-in staff only: nothing for anonymous callers.
revoke execute on function public.is_class_teacher(uuid) from public, anon;
revoke execute on function public.can_view_class_results(uuid) from public, anon;
revoke execute on function public.class_results(uuid, uuid) from public, anon;
