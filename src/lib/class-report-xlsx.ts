import ExcelJS from "exceljs";
import type { ClassReport } from "@/lib/class-report";
import { ordinal } from "@/lib/reports";

const BRAND = "FF1D3F9A";
const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(iso)) : "";

/** A short line saying what the report is limited to, for the page header. */
export function filterLine(r: ClassReport) {
  const parts = [r.termLabel, r.filters.subjectName || "All subjects", r.filters.typeLabel];
  if (r.filters.round) parts.push(r.filters.round);
  return parts.filter(Boolean).join("  ·  ");
}

const thin = { style: "thin" as const, color: { argb: "FFD0D5DD" } };
const borders = { top: thin, left: thin, bottom: thin, right: thin };

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = borders;
  });
  row.height = 32;
}

/**
 * The class's results as an Excel workbook: a "Broadsheet" sheet (each student against each subject, with position
 * and average) and an "All results" sheet listing every individual result. Set up to print on one page wide.
 */
export async function classReportXlsx(r: ClassReport): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Peculiar CBT";
  wb.created = new Date(r.generatedAt);
  wb.title = `${r.className} results`;

  // ---- Sheet 1: the broadsheet
  const ws = wb.addWorksheet("Broadsheet", {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: "&LGenerated &D&RPage &P of &N" },
  });
  const nCols = 4 + r.columns.length;
  const title = (rowNo: number, text: string, size: number, bold = false, color = "FF111827") => {
    const row = ws.getRow(rowNo);
    row.getCell(1).value = text;
    row.getCell(1).font = { size, bold, color: { argb: color } };
    ws.mergeCells(rowNo, 1, rowNo, Math.max(nCols, 4));
  };
  title(1, r.schoolName || "Class results", 16, true, BRAND);
  title(2, `Class results — ${r.className}${r.sectionName ? ` (${r.sectionName})` : ""}`, 13, true);
  title(3, filterLine(r), 10, false, "FF475467");
  title(4, r.classTeachers.length ? `Class teacher${r.classTeachers.length > 1 ? "s" : ""}: ${r.classTeachers.join(", ")}` : "Class teacher: not assigned", 10, false, "FF475467");

  const headerRow = 6;
  const head = ws.getRow(headerRow);
  head.values = ["Pos.", "Admission no.", "Student", ...r.columns.map((c) => c.label), "Average %"];
  styleHeader(head);

  r.rows.forEach((s, i) => {
    const row = ws.getRow(headerRow + 1 + i);
    row.values = [s.position ? ordinal(s.position) : "", s.admissionNo, s.name, ...r.columns.map((c) => s.cells[c.key] ?? null), s.average];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = borders;
      if (col > 3) {
        cell.numFmt = "0.0";
        cell.alignment = { horizontal: "right" };
        const v = typeof cell.value === "number" ? cell.value : null;
        if (v != null && v < 50) cell.font = { color: { argb: "FFB42318" } };
        if (col === nCols) cell.font = { bold: true, color: { argb: v != null && v < 50 ? "FFB42318" : "FF111827" } };
      }
      if (i % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } };
    });
  });
  const avgRow = ws.getRow(headerRow + 1 + r.rows.length);
  avgRow.values = ["", "", "Class average", ...r.columns.map((c) => c.classAverage), r.classAverage];
  avgRow.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { bold: true };
    cell.border = borders;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2FF" } };
    if (col > 3) {
      cell.numFmt = "0.0";
      cell.alignment = { horizontal: "right" };
    }
  });
  const note = ws.getRow(headerRow + 3 + r.rows.length);
  note.getCell(1).value = "Figures are percentages. Marks below 50 are shown in red. A blank means the student has no result for that column.";
  note.getCell(1).font = { italic: true, size: 9, color: { argb: "FF667085" } };

  ws.getColumn(1).width = 7;
  ws.getColumn(2).width = 16;
  ws.getColumn(3).width = 30;
  for (let i = 0; i < r.columns.length; i++) ws.getColumn(4 + i).width = 14;
  ws.getColumn(nCols).width = 12;
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: headerRow }];
  ws.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;

  // ---- Sheet 2: every individual result
  const dt = wb.addWorksheet("All results", {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    headerFooter: { oddFooter: "&LGenerated &D&RPage &P of &N" },
  });
  const dh = dt.getRow(1);
  dh.values = ["Student", "Admission no.", "Subject", "Test", "Type", "Round", "Score", "Out of", "Percent", "Date submitted"];
  styleHeader(dh);
  r.details.forEach((d, i) => {
    const row = dt.getRow(2 + i);
    row.values = [d.student, d.admissionNo, d.subject, d.title, d.type, d.round, d.score, d.max, d.percent, when(d.submittedAt)];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = borders;
      if (col === 7 || col === 8) cell.numFmt = "0.0";
      if (col === 9) {
        cell.numFmt = "0.0";
        if (typeof cell.value === "number" && cell.value < 50) cell.font = { color: { argb: "FFB42318" } };
      }
    });
  });
  [28, 16, 24, 34, 12, 12, 9, 9, 10, 20].forEach((w, i) => (dt.getColumn(i + 1).width = w));
  dt.views = [{ state: "frozen", ySplit: 1 }];
  dt.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 10 } };
  dt.pageSetup.printTitlesRow = "1:1";

  return new Uint8Array(await wb.xlsx.writeBuffer());
}
