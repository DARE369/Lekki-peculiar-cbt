import "server-only";
import { fullName, getStructure } from "@/lib/data";
import { TYPE_LABEL, kindOf } from "@/lib/labels";
import { buildBroadsheet, percent } from "@/lib/reports";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import type { AssessmentType } from "@/lib/types";

/** What a class report can be limited to. */
export const CLASS_REPORT_TYPES = { all: "Tests, exams & mocks", test: "Tests only", exam: "Exams only", mock_test: "Test mocks only", mock: "Exam mocks only", practice: "Practice only" } as const;
export type ClassReportType = keyof typeof CLASS_REPORT_TYPES;

export interface ClassReportRow {
  position: number | null;
  studentId: string;
  admissionNo: string;
  name: string;
  photoPath: string | null;
  cells: Record<string, number | null>;
  average: number | null;
}
export interface ClassReportDetail {
  student: string;
  admissionNo: string;
  subject: string;
  title: string;
  type: string;
  round: string;
  score: number | null;
  max: number | null;
  percent: number | null;
  submittedAt: string | null;
}

/** Everything one class's results page, print view, Excel file and PDF need, built once so they always agree. */
export interface ClassReport {
  classId: string;
  className: string;
  sectionName: string;
  schoolName: string;
  termId: string;
  termLabel: string;
  classTeachers: string[];
  /** the person looking is this class's class teacher */
  viewerIsClassTeacher: boolean;
  filters: { subjectId: string; subjectName: string; type: ClassReportType; typeLabel: string; round: string };
  by: "subject" | "assessment";
  /** columns are one per subject and kind (test or exam) */
  split: boolean;
  columns: { key: string; label: string; classAverage: number | null }[];
  rows: ClassReportRow[];
  details: ClassReportDetail[];
  classAverage: number | null;
  subjectsSeen: string[];
  availableRounds: string[];
  generatedAt: string;
}

interface RpcAttempt {
  id: string;
  student_id: string;
  score: number | null;
  max_score: number | null;
  submitted_at: string | null;
  assessment: { id: string; title: string; type: AssessmentType; subject_id: string; term_id: string; sequence_label: string | null };
}
interface StudentRow {
  id: string;
  admission_no: string;
  first_name: string;
  last_name: string;
  other_names: string | null;
  photo_path: string | null;
}

/**
 * Loads a class's results for a term. A class teacher (and the Head of Section) gets every subject; any other
 * teacher gets only what they were already allowed to see. Returns null if the class doesn't exist or this person
 * has no business with it.
 */
export async function loadClassReport(opts: {
  classId: string;
  termId?: string;
  subjectId?: string;
  type?: string;
  round?: string;
  /** keep tests and exams in separate columns (the default when every subject and type is shown) */
  split?: boolean;
}): Promise<ClassReport | null> {
  const s = await getStructure();
  const cls = s.classById.get(opts.classId);
  if (!cls) return null;
  const termId = opts.termId || s.currentTerm?.id || "";
  const type: ClassReportType = opts.type && opts.type in CLASS_REPORT_TYPES ? (opts.type as ClassReportType) : "all";
  const subjectId = opts.subjectId ?? "";
  const round = opts.round ?? "";

  const supabase = await createClient();
  const { data: canView } = await supabase.rpc("can_view_class_results", { cls: opts.classId });
  if (!canView) return null;
  await supabase.rpc("finalize_expired_attempts");
  const [{ data: results }, { data: isCt }, { data: roster }, { data: school }] = await Promise.all([
    supabase.rpc("class_results", { p_class: opts.classId, p_term: termId }),
    supabase.rpc("is_class_teacher", { cls: opts.classId }),
    supabase
      .from("students")
      .select("id, admission_no, first_name, last_name, other_names, photo_path")
      .eq("class_id", opts.classId)
      .eq("active", true)
      .order("last_name"),
    supabase.from("schools").select("name").maybeSingle(),
  ]);

  const all = ((results ?? []) as RpcAttempt[]).filter((a) => a.assessment);
  const availableRounds = [...new Set(all.flatMap((a) => (a.assessment.sequence_label ? [a.assessment.sequence_label] : [])))].sort();
  const filtered = all.filter(
    (a) =>
      (type === "all" ? a.assessment.type !== "practice" : a.assessment.type === type) &&
      (!subjectId || a.assessment.subject_id === subjectId) &&
      (!round || a.assessment.sequence_label === round),
  );
  const subjectsSeen = [...new Set(all.map((a) => a.assessment.subject_id))];

  const students = new Map(((roster ?? []) as StudentRow[]).map((x) => [x.id, x]));
  const missing = [...new Set(filtered.map((a) => a.student_id))].filter((id) => !students.has(id));
  if (missing.length) {
    const { data } = await supabase.from("students").select("id, admission_no, first_name, last_name, other_names, photo_path").in("id", missing);
    for (const x of (data ?? []) as StudentRow[]) students.set(x.id, x);
  }

  const titles = new Map(filtered.map((a) => [a.assessment.id, a.assessment.title]));
  const by = subjectId ? "assessment" : "subject";
  // Tests and exams get their own column for each subject, so one never hides inside the other.
  const split = !subjectId && type === "all" && opts.split !== false;
  const kindWord = (k: string) => (k === "exam" ? "Exam" : "Test");
  const splitKey = (a: RpcAttempt) => `${a.assessment.subject_id}|${kindOf(a.assessment.type) === "exam" ? "exam" : "test"}`;
  const sheet = buildBroadsheet(
    filtered.map((a) => ({ student_id: a.student_id, score: a.score, max_score: a.max_score, assessment: split ? { ...a.assessment, subject_id: splitKey(a) } : a.assessment })),
    [...students.keys()],
    by,
    (k) => {
      if (subjectId) return titles.get(k) ?? k;
      if (split) {
        const [sid, kind] = k.split("|");
        return `${s.subjectById.get(sid)?.name ?? sid} (${kindWord(kind)})`;
      }
      return s.subjectById.get(k)?.name ?? k;
    },
  );
  const rows: ClassReportRow[] = [...sheet.rows]
    .map((r) => {
      const st = students.get(r.studentId);
      return st
        ? { position: r.position, studentId: r.studentId, admissionNo: st.admission_no, name: fullName(st), photoPath: st.photo_path, cells: r.cells, average: r.average }
        : null;
    })
    .filter((r): r is ClassReportRow => r !== null)
    .sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999) || a.name.localeCompare(b.name));
  const avgs = rows.map((r) => r.average).filter((v): v is number => v != null);

  const details: ClassReportDetail[] = filtered
    .map((a) => {
      const st = students.get(a.student_id);
      return {
        student: st ? fullName(st) : "",
        admissionNo: st?.admission_no ?? "",
        subject: s.subjectById.get(a.assessment.subject_id)?.name ?? "",
        title: a.assessment.title,
        type: TYPE_LABEL[a.assessment.type] ?? a.assessment.type,
        round: a.assessment.sequence_label ?? "",
        score: a.score,
        max: a.max_score,
        percent: percent(a),
        submittedAt: a.submitted_at,
      };
    })
    .filter((d) => d.student)
    .sort((a, b) => a.student.localeCompare(b.student) || a.subject.localeCompare(b.subject) || (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""));

  // Who the class teachers are (names are shown to anyone who may open the class, so this is read with the service key).
  let classTeachers: string[] = [];
  if (s.currentSessionId) {
    const { data: ct } = await createAdminClient()
      .from("class_teachers")
      .select("staff:teacher_id(full_name)")
      .eq("class_id", opts.classId)
      .eq("session_id", s.currentSessionId);
    classTeachers = ((ct ?? []) as unknown as { staff: { full_name: string } | null }[]).map((r) => r.staff?.full_name ?? "").filter(Boolean).sort();
  }

  const term = s.terms.find((t) => t.id === termId);
  return {
    classId: opts.classId,
    className: cls.name,
    sectionName: s.sectionOfClass(opts.classId)?.name ?? "",
    schoolName: (school as { name?: string } | null)?.name ?? "",
    termId,
    termLabel: term ? `${term.session_name} · ${term.name}` : "",
    classTeachers,
    viewerIsClassTeacher: Boolean(isCt),
    filters: { subjectId, subjectName: subjectId ? (s.subjectById.get(subjectId)?.name ?? "") : "", type, typeLabel: CLASS_REPORT_TYPES[type], round },
    by,
    split,
    columns: sheet.columns,
    rows,
    details,
    classAverage: avgs.length ? Math.round((avgs.reduce((x, y) => x + y, 0) / avgs.length) * 10) / 10 : null,
    subjectsSeen,
    availableRounds,
    generatedAt: new Date().toISOString(),
  };
}
