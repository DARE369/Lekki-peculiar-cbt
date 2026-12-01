import type { Metadata } from "next";
import { FileDown, FileSpreadsheet, Table2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScoreCell } from "@/components/charts";
import { PrintButton } from "@/components/print-button";
import { Avatar, Badge, Card, EmptyState, PageHeader, Select, Table, Td, Th, cn } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { CLASS_REPORT_TYPES, loadClassReport } from "@/lib/class-report";
import { getStructure } from "@/lib/data";
import { signPhotos } from "@/lib/photos";
import { ordinal } from "@/lib/reports";

export const metadata: Metadata = { title: "Class results" };

const TYPES = CLASS_REPORT_TYPES;

export default async function ClassBroadsheet(props: PageProps<"/reports/class/[classId]">) {
  const { classId } = await props.params;
  const sp = await props.searchParams;
  const staff = await requireStaff();
  const s = await getStructure();
  const termId = typeof sp.term === "string" ? sp.term : (s.currentTerm?.id ?? "");
  const subjectId = typeof sp.subject === "string" && sp.subject ? sp.subject : "";
  const roundFilter = typeof sp.round === "string" ? sp.round : "";
  const report = await loadClassReport({ classId, termId, subjectId, type: typeof sp.type === "string" ? sp.type : undefined, round: roundFilter, split: sp.split !== "0" });
  if (!report) notFound();
  const { columns, rows, subjectsSeen, availableRounds } = report;
  const type = report.filters.type;
  const photos = await signPhotos(rows.map((r) => r.photoPath));
  const sheet = { columns };
  const cls = { name: report.className };

  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ term: termId, type, ...(subjectId ? { subject: subjectId } : {}), ...(roundFilter ? { round: roundFilter } : {}), ...(sp.split === "0" ? { split: "0" } : {}), ...patch });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `?${p.toString()}`;
  };

  const download = (format: "pdf" | "xlsx" | "csv") => `/api/reports/class/${classId}${qs({ format })}`;
  const btn = "no-print inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm hover:bg-surface-2";

  return (
    <div className="broadsheet-print space-y-6">
      {/* On paper: a proper heading (the school, the class, the term and the class teacher). */}
      <div className="hidden print:block">
        {report.schoolName ? <p className="text-lg font-bold">{report.schoolName}</p> : null}
        <p className="text-base font-semibold">
          Class results — {report.className}
          {report.sectionName ? ` (${report.sectionName})` : ""}
        </p>
        <p className="text-sm">
          {[report.termLabel, report.filters.subjectName || "All subjects", report.filters.typeLabel, report.filters.round].filter(Boolean).join("  ·  ")}
        </p>
        <p className="text-sm">{report.classTeachers.length ? `Class teacher${report.classTeachers.length > 1 ? "s" : ""}: ${report.classTeachers.join(", ")}` : ""}</p>
        <p className="text-xs text-muted">Printed {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(report.generatedAt))}</p>
      </div>

      <div className="print:hidden">
        <PageHeader
          icon={Table2}
          back={{ href: "/reports", label: "Reports" }}
          title={`${cls.name} — ${subjectId ? s.subjectById.get(subjectId)?.name : "all subjects"}`}
          description={
            report.viewerIsClassTeacher
              ? "You are this class's teacher: every subject is shown, with each student's average and position. Print it, or download it as a PDF or spreadsheet."
              : staff.isAdmin
                ? "Average percentage per subject for the term. Click a subject to see each test."
                : "Only the subjects you teach this class are shown. Click a subject to see each test."
          }
          actions={
            <>
              <a href={download("pdf")} className={btn}>
                <FileDown className="size-4" aria-hidden /> PDF
              </a>
              <a href={download("xlsx")} className={btn}>
                <FileSpreadsheet className="size-4" aria-hidden /> Excel
              </a>
              <a href={download("csv")} className={btn}>
                CSV
              </a>
              <PrintButton />
            </>
          }
        />
        <p className="-mt-3 text-sm text-muted">
          {report.classTeachers.length ? (
            <>
              Class teacher{report.classTeachers.length > 1 ? "s" : ""}: <span className="font-medium text-text">{report.classTeachers.join(", ")}</span>
              {report.viewerIsClassTeacher ? <Badge tone="brand" className="ml-2">That&apos;s you</Badge> : null}
            </>
          ) : (
            "No class teacher assigned yet."
          )}
        </p>
      </div>
      <form className="no-print flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-muted">Term</span>
          <Select name="term" defaultValue={termId} className="w-56">
            {s.terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.session_name} · {t.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted">Subject</span>
          <Select name="subject" defaultValue={subjectId} className="w-56">
            <option value="">All subjects (combined)</option>
            {subjectsSeen.map((id) => (
              <option key={id} value={id}>
                {s.subjectById.get(id)?.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted">Include</span>
          <Select name="type" defaultValue={type} className="w-52">
            {Object.entries(TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </label>
        {availableRounds.length > 0 ? (
          <label className="space-y-1">
            <span className="block text-xs text-muted">Round</span>
            <Select name="round" defaultValue={roundFilter} className="w-44">
              <option value="">All rounds</option>
              {availableRounds.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </Select>
          </label>
        ) : null}
        {!subjectId && type === "all" ? (
          <label className="flex h-10 items-center gap-2 text-sm">
            <input type="hidden" name="split" value="0" />
            <input type="checkbox" name="split" value="1" defaultChecked={report.split} className="accent-[var(--brand)]" />
            Show tests and exams separately
          </label>
        ) : null}
        <button className="h-10 rounded-lg border border-border px-4 text-sm hover:bg-surface-2">Show</button>
      </form>

      <Card>
        {sheet.columns.length === 0 ? (
          <EmptyState title="No results yet for this selection">Try another term or subject, or check back after the exam.</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Pos.</Th>
                <Th>Student</Th>
                {sheet.columns.map((c) => (
                  <Th key={c.key} className="text-right">
                    {subjectId ? (
                      <Link href={`/reports/assessment/${c.key}?class=${classId}`} className="hover:text-brand">
                        {c.label}
                      </Link>
                    ) : (
                      <Link href={qs({ subject: c.key.split("|")[0], ...(report.split ? { type: c.key.endsWith("|exam") ? "exam" : "test" } : {}) })} className="hover:text-brand">
                        {c.label}
                      </Link>
                    )}
                  </Th>
                ))}
                <Th className="text-right">Average</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.studentId}>
                  <Td className="tabular-nums">{r.position ? ordinal(r.position) : "—"}</Td>
                  <Td>
                    <Link href={`/reports/student/${r.studentId}?term=${termId}`} className="flex items-center gap-2 hover:underline">
                      <Avatar src={r.photoPath ? photos.get(r.photoPath) : null} name={r.name} size={28} />
                      <span className="font-medium">{r.name}</span>
                    </Link>
                  </Td>
                  {sheet.columns.map((c) => (
                    <Td key={c.key} className="text-right">
                      <ScoreCell value={r.cells[c.key]} />
                    </Td>
                  ))}
                  <Td className="text-right font-semibold">
                    <ScoreCell value={r.average} />
                  </Td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-surface-2">
                <Td />
                <Td className="font-medium">Class average</Td>
                {sheet.columns.map((c) => (
                  <Td key={c.key} className={cn("text-right font-medium tabular-nums")}>
                    {c.classAverage ?? "—"}
                  </Td>
                ))}
                <Td />
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>
      <p className="text-xs text-muted">Figures are percentages. Marks below 50 are shown in red. “—” means the student has no result for that column.</p>
    </div>
  );
}

