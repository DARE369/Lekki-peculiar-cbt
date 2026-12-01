import ExcelJS from "exceljs";
import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { ClassReport } from "@/lib/class-report";
import { classReportPdf } from "@/lib/class-report-pdf";
import { classReportXlsx } from "@/lib/class-report-xlsx";

function report(over: Partial<ClassReport> & { students?: number; subjects?: string[] } = {}): ClassReport {
  const subjects = over.subjects ?? ["Mathematics", "English Language", "Basic Science"];
  const n = over.students ?? 3;
  const columns = subjects.map((label, i) => ({ key: `s${i}`, label, classAverage: 60 + i }));
  const names = ["Ada Okafor", "Bola Adeyemi", "Chidi Eze", "Dayo Bello", "Efe Musa"];
  const rows = Array.from({ length: n }, (_, i) => ({
    position: i + 1,
    studentId: `st${i}`,
    admissionNo: `LPS/2026/${String(i + 1).padStart(4, "0")}`,
    name: i < names.length ? names[i] : `Student ${i + 1}`,
    photoPath: null,
    cells: Object.fromEntries(columns.map((c, ci) => [c.key, (i + ci) % 7 === 0 ? null : 90 - i - ci * 3])) as Record<string, number | null>,
    average: 80 - i,
  }));
  return {
    classId: "c1",
    className: "Year 4 Gold",
    sectionName: "Elementary",
    schoolName: "Lekki Peculiar School",
    termId: "t1",
    termLabel: "2026/2027 · First Term",
    classTeachers: ["Mrs Ada Bello"],
    viewerIsClassTeacher: true,
    filters: { subjectId: "", subjectName: "", type: "all", typeLabel: "Tests, exams & mocks", round: "" },
    by: "subject",
    split: false,
    columns,
    rows,
    details: rows.slice(0, 2).map((r) => ({ student: r.name, admissionNo: r.admissionNo, subject: "Mathematics", title: "Maths Test 1", type: "Test", round: "1st CA", score: 8, max: 10, percent: 80, submittedAt: "2026-11-20T10:00:00Z" })),
    classAverage: 70.5,
    subjectsSeen: [],
    availableRounds: [],
    generatedAt: "2026-11-27T12:00:00Z",
    ...over,
  };
}
const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

/** The text a PDF actually draws: decompress every stream and read back the (hex) strings shown by the text operators. */
function pdfText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const start = raw.indexOf("stream", from, "latin1");
    if (start < 0) break;
    const end = raw.indexOf("endstream", start, "latin1");
    if (end < 0) break;
    let body = raw.subarray(start + 6, end);
    if (body[0] === 0x0d) body = body.subarray(1);
    if (body[0] === 0x0a) body = body.subarray(1);
    let text: string;
    try {
      text = inflateSync(body).toString("latin1");
    } catch {
      text = body.toString("latin1");
    }
    for (const m of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) out.push(Buffer.from(m[1], "hex").toString("latin1"));
    from = end + 9;
  }
  return out.join("\n");
}

describe("class results PDF", () => {
  it("makes a valid landscape A4 PDF with the school, class, term, teacher and every student", async () => {
    const bytes = await classReportPdf(report());
    expect(latin1(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(Math.round(doc.getPage(0).getWidth())).toBe(842);
    expect(Math.round(doc.getPage(0).getHeight())).toBe(595);
    const text = pdfText(bytes);
    for (const s of ["Lekki Peculiar School", "Year 4 Gold", "First Term", "Mrs Ada Bello", "Ada Okafor", "Chidi Eze", "Class average", "Mathematics", "Page 1 of 1"]) {
      expect(text, s).toContain(s);
    }
  });

  it("carries a long class onto more pages, with page numbers and the headings repeated", async () => {
    const bytes = await classReportPdf(report({ students: 70 }));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    const text = pdfText(bytes);
    expect(text).toContain(`Page 1 of ${doc.getPageCount()}`);
    expect(text).toContain(`Page ${doc.getPageCount()} of ${doc.getPageCount()}`);
    expect(text).toContain("Student 70");
    expect(text).toContain("(continued)");
    expect(text.match(/Adm\. no\./g)!.length).toBe(doc.getPageCount()); // headings repeat on every page
  });

  it("copes with more subjects than fit across one page by continuing them in further column groups", async () => {
    const many = Array.from({ length: 40 }, (_, i) => `Subject number ${i + 1}`);
    const bytes = await classReportPdf(report({ subjects: many, students: 12 }));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    const text = pdfText(bytes);
    expect(text).toMatch(/Subjects, part 1 of \d/);
    expect(text).toContain("Class average");
  });

  it("never breaks on names or titles the PDF fonts can't draw", async () => {
    const r = report();
    r.rows[0].name = "Фёдор Иванов 😀 – “Ada” O’Brien";
    r.columns[0].label = "Mathematics — Ünïcödé 数学";
    r.classTeachers = ["Mrs 王 Chinwe"];
    const bytes = await classReportPdf(r);
    expect(latin1(bytes.slice(0, 5))).toBe("%PDF-");
    await expect(PDFDocument.load(bytes)).resolves.toBeTruthy();
  });

  it("shortens a very long name instead of running into the next column", async () => {
    const r = report();
    r.rows[0].name = "Oluwafunmilayo Chidinma Ogechukwu Temitope Abayomi Adewale-Johnson the Third";
    const bytes = await classReportPdf(r);
    expect(pdfText(bytes)).toContain("...");
  });

  it("says so, instead of drawing an empty table, when there are no results", async () => {
    const bytes = await classReportPdf(report({ columns: [], rows: [], details: [], classAverage: null }));
    expect(pdfText(bytes)).toContain("No results yet for this selection");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("says when no class teacher is assigned", async () => {
    expect(pdfText(await classReportPdf(report({ classTeachers: [] })))).toContain("Class teacher: not assigned");
  });
});

describe("class results Excel file", () => {
  async function open(r: ClassReport) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await classReportXlsx(r)) as unknown as ArrayBuffer);
    return wb;
  }

  it("has a broadsheet with the heading, a row per student, numbers (not text), and a class-average row", async () => {
    const wb = await open(report());
    const ws = wb.getWorksheet("Broadsheet")!;
    expect(ws.getCell("A1").value).toBe("Lekki Peculiar School");
    expect(String(ws.getCell("A2").value)).toContain("Year 4 Gold");
    expect(String(ws.getCell("A3").value)).toContain("First Term");
    expect(String(ws.getCell("A4").value)).toBe("Class teacher: Mrs Ada Bello");
    expect(ws.getRow(6).values).toEqual([undefined, "Pos.", "Admission no.", "Student", "Mathematics", "English Language", "Basic Science", "Average %"]);
    expect(ws.getRow(7).getCell(1).value).toBe("1st");
    expect(ws.getRow(7).getCell(3).value).toBe("Ada Okafor");
    expect(typeof ws.getRow(8).getCell(4).value).toBe("number");
    expect(ws.getRow(7).getCell(6).value).toBeCloseTo(84, 5); // Basic Science
    expect(ws.getRow(7).getCell(7).value).toBe(80); // Average
    const avg = ws.getRow(10);
    expect(avg.getCell(3).value).toBe("Class average");
    expect(avg.getCell(4).value).toBe(60);
    expect(avg.getCell(7).value).toBe(70.5);
  });

  it("leaves a blank, not a zero, where a student has no result, and marks low scores red", async () => {
    const r = report();
    r.rows[0].cells.s0 = null;
    r.rows[1].cells.s0 = 31.5;
    const ws = (await open(r)).getWorksheet("Broadsheet")!;
    expect(ws.getRow(7).getCell(4).value ?? null).toBeNull();
    expect((ws.getRow(8).getCell(4).font as { color?: { argb?: string } }).color?.argb).toBe("FFB42318");
  });

  it("freezes the headings and the student columns so they stay in view while scrolling", async () => {
    const ws = (await open(report())).getWorksheet("Broadsheet")!;
    expect(ws.views[0]).toMatchObject({ state: "frozen", xSplit: 3, ySplit: 6 });
  });

  it("lists every individual result on a second sheet", async () => {
    const ws = (await open(report())).getWorksheet("All results")!;
    expect(ws.getRow(1).values).toEqual([undefined, "Student", "Admission no.", "Subject", "Test", "Type", "Round", "Score", "Out of", "Percent", "Date submitted"]);
    expect(ws.getRow(2).getCell(1).value).toBe("Ada Okafor");
    expect(ws.getRow(2).getCell(4).value).toBe("Maths Test 1");
    expect(ws.getRow(2).getCell(7).value).toBe(8);
    expect(ws.getRow(2).getCell(9).value).toBe(80);
    expect(String(ws.getRow(2).getCell(10).value)).toContain("Nov 2026");
  });

  it("keeps text that looks like a formula as text", async () => {
    const r = report();
    r.rows[0].name = "=HYPERLINK(\"http://evil.example\")";
    const cell = (await open(r)).getWorksheet("Broadsheet")!.getRow(7).getCell(3);
    expect(typeof cell.value).toBe("string");
    expect(cell.type).not.toBe(ExcelJS.ValueType.Formula);
  });

  it("copes with no results at all", async () => {
    const wb = await open(report({ columns: [], rows: [], details: [], classAverage: null }));
    expect(wb.getWorksheet("Broadsheet")).toBeTruthy();
    expect(wb.getWorksheet("All results")).toBeTruthy();
  });
});
