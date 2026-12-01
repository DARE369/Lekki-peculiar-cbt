import { getStaff } from "@/lib/auth";
import { csvSafe } from "@/lib/calculator-log";
import { loadClassReport } from "@/lib/class-report";
import { classReportPdf } from "@/lib/class-report-pdf";
import { classReportXlsx } from "@/lib/class-report-xlsx";
import { toCsv } from "@/lib/reports";

/**
 * A class's results as a download: ?format=pdf (formatted, landscape), xlsx (Excel: broadsheet plus every individual
 * result) or csv (the default). The same filters as the page: term, subject, type, round. What is in the file is
 * exactly what this person may see on the page: a class teacher gets every subject, other teachers only their own.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/reports/class/[classId]">) {
  if (!(await getStaff())) return new Response("Not signed in", { status: 401 });
  const { classId } = await ctx.params;
  const url = new URL(req.url);
  const format = url.searchParams.get("format") ?? "csv";
  if (!["csv", "xlsx", "pdf"].includes(format)) return new Response("Choose format=pdf, xlsx or csv", { status: 400 });

  const report = await loadClassReport({
    classId,
    termId: url.searchParams.get("term") ?? undefined,
    subjectId: url.searchParams.get("subject") ?? undefined,
    type: url.searchParams.get("type") ?? undefined,
    round: url.searchParams.get("round") ?? undefined,
    split: url.searchParams.get("split") !== "0",
  });
  if (!report) return new Response("Not found", { status: 404 });

  const base = `${report.className} results ${report.termLabel}`.replace(/[^\w\- ]+/g, "").replace(/\s+/g, " ").trim();
  const headers = (type: string, ext: string) => ({
    "content-type": type,
    "content-disposition": `attachment; filename="${base}.${ext}"`,
    // Pupils' results: never kept by a shared cache.
    "cache-control": "private, no-store",
  });

  if (format === "pdf") return new Response(Buffer.from(await classReportPdf(report)), { headers: headers("application/pdf", "pdf") });
  if (format === "xlsx") {
    return new Response(Buffer.from(await classReportXlsx(report)), { headers: headers("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx") });
  }
  const csv = toCsv([
    ["Position", "Admission no.", "Student", ...report.columns.map((c) => csvSafe(c.label)), "Average"],
    ...report.rows.map((r) => [r.position ?? "", csvSafe(r.admissionNo), csvSafe(r.name), ...report.columns.map((c) => r.cells[c.key]), r.average]),
    ["", "", "Class average", ...report.columns.map((c) => c.classAverage), report.classAverage],
  ]);
  return new Response("﻿" + csv, { headers: headers("text/csv; charset=utf-8", "csv") });
}
