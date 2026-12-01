import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ClassReport } from "@/lib/class-report";
import { ordinal } from "@/lib/reports";

const PAGE_W = 842; // A4 landscape, in points
const PAGE_H = 595;
const MARGIN = 36;
const ROW_H = 17;
const FOOT = 26;
const BRAND = rgb(0.114, 0.247, 0.604);
const TEXT = rgb(0.067, 0.094, 0.153);
const MUTED = rgb(0.4, 0.44, 0.52);
const RED = rgb(0.71, 0.14, 0.09);
const STRIPE = rgb(0.976, 0.98, 0.984);
const AVG_FILL = rgb(0.933, 0.949, 1);
const LINE = rgb(0.82, 0.835, 0.867);

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(iso));

/** The standard PDF fonts cover Western European text only; anything else becomes "?" rather than breaking the file. */
function makeSafe(font: PDFFont) {
  const ok = new Set(font.getCharacterSet());
  return (s: string) =>
    [...s.replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/×/g, "x")]
      .map((ch) => (ok.has(ch.codePointAt(0)!) ? ch : "?"))
      .join("");
}

/** Shortens text with "..." until it fits the width. */
function fit(text: string, font: PDFFont, size: number, maxW: number) {
  if (font.widthOfTextAtSize(text, size) <= maxW) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t + "...", size) > maxW) t = t.slice(0, -1);
  return t + "...";
}

/** Breaks text into at most `maxLines` lines that fit the width (the last line is shortened if it still doesn't). */
function wrap(text: string, font: PDFFont, size: number, maxW: number, maxLines: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  const out = lines.slice(0, maxLines);
  if (lines.length > maxLines) out[maxLines - 1] = fit(out[maxLines - 1] + " " + lines.slice(maxLines).join(" "), font, size, maxW);
  return out.map((l) => fit(l, font, size, maxW));
}

/**
 * The class's results as a formatted PDF: a landscape A4 broadsheet with the school name, the class, term and
 * class teacher at the top, one row per student (position, admission number, name, a column per subject, average),
 * a class-average row, and page numbers. Long classes continue on further pages with the headings repeated; if there
 * are too many subjects for one page width they continue in further column groups.
 */
export async function classReportPdf(r: ClassReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${r.className} results`);
  doc.setAuthor("Peculiar CBT");
  doc.setCreator("Peculiar CBT");
  doc.setCreationDate(new Date(r.generatedAt));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const safe = makeSafe(font);

  const pages: PDFPage[] = [];
  const addPage = () => {
    const p = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(p);
    return p;
  };
  const usableW = PAGE_W - 2 * MARGIN;

  // ---- Column layout. Fixed columns, then subject columns, then the average.
  const POS = 32;
  const ADM = 62;
  const NAME = 150;
  const AVG = 50;
  const MIN_SUBJECT = 32;
  const room = usableW - POS - ADM - NAME - AVG;
  const perGroup = Math.max(1, Math.floor(room / MIN_SUBJECT));
  const groups: (typeof r.columns)[] = [];
  for (let i = 0; i < Math.max(r.columns.length, 1); i += perGroup) groups.push(r.columns.slice(i, i + perGroup));

  let page = addPage();
  let y = PAGE_H - MARGIN;

  const drawTitleBlock = (continued: boolean) => {
    if (!continued) {
      if (r.schoolName) {
        page.drawText(safe(r.schoolName), { x: MARGIN, y: y - 14, size: 15, font: bold, color: BRAND });
        y -= 22;
      }
      page.drawText(safe(`Class results - ${r.className}${r.sectionName ? ` (${r.sectionName})` : ""}`), { x: MARGIN, y: y - 12, size: 12, font: bold, color: TEXT });
      y -= 18;
      const sub = [r.termLabel, r.filters.subjectName || "All subjects", r.filters.typeLabel, r.filters.round].filter(Boolean).join("   |   ");
      page.drawText(fit(safe(sub), font, 9, usableW), { x: MARGIN, y: y - 10, size: 9, font, color: MUTED });
      y -= 14;
      const ct = r.classTeachers.length ? `Class teacher${r.classTeachers.length > 1 ? "s" : ""}: ${r.classTeachers.join(", ")}` : "Class teacher: not assigned";
      page.drawText(fit(safe(ct), font, 9, usableW), { x: MARGIN, y: y - 10, size: 9, font, color: MUTED });
      y -= 20;
    } else {
      page.drawText(fit(safe(`${r.className} - ${r.termLabel} (continued)`), bold, 10, usableW), { x: MARGIN, y: y - 10, size: 10, font: bold, color: BRAND });
      y -= 22;
    }
  };

  const noResults = r.columns.length === 0 || r.rows.length === 0;
  drawTitleBlock(false);
  if (noResults) {
    page.drawText("No results yet for this selection.", { x: MARGIN, y: y - 14, size: 11, font, color: MUTED });
  }

  groups.forEach((cols, gi) => {
    if (noResults) return;
    const colW = Math.min(76, room / cols.length);
    const rotate = colW < 56;
    const headH = rotate ? 78 : 34;
    const tableW = POS + ADM + NAME + colW * cols.length + AVG;
    if (gi > 0) {
      page = addPage();
      y = PAGE_H - MARGIN;
      drawTitleBlock(true);
    }
    if (groups.length > 1) {
      page.drawText(safe(`Subjects, part ${gi + 1} of ${groups.length}`), { x: MARGIN, y: y - 8, size: 8, font, color: MUTED });
      y -= 14;
    }

    const drawHead = () => {
      page.drawRectangle({ x: MARGIN, y: y - headH, width: tableW, height: headH, color: BRAND });
      const labelY = y - headH + 6;
      const heads: [string, number, number, boolean][] = [["Pos.", MARGIN, POS, false], ["Adm. no.", MARGIN + POS, ADM, false], ["Student", MARGIN + POS + ADM, NAME, false]];
      for (const [t, x, w] of heads) page.drawText(safe(t), { x: x + 4, y: labelY, size: 8, font: bold, color: rgb(1, 1, 1), maxWidth: w - 6 });
      cols.forEach((c, i) => {
        const x = MARGIN + POS + ADM + NAME + i * colW;
        if (rotate) {
          const label = fit(safe(c.label), bold, 7.5, headH - 12);
          page.drawText(label, { x: x + colW / 2 + 3, y: y - headH + 6, size: 7.5, font: bold, color: rgb(1, 1, 1), rotate: degrees(90) });
        } else {
          const lines = wrap(safe(c.label), bold, 8, colW - 6, 3);
          lines.forEach((l, li) => page.drawText(l, { x: x + (colW - bold.widthOfTextAtSize(l, 8)) / 2, y: y - 12 - li * 9.5, size: 8, font: bold, color: rgb(1, 1, 1) }));
        }
      });
      const ax = MARGIN + POS + ADM + NAME + cols.length * colW;
      page.drawText("Average", { x: ax + (AVG - bold.widthOfTextAtSize("Average", 8)) / 2, y: labelY, size: 8, font: bold, color: rgb(1, 1, 1) });
      y -= headH;
    };

    const cell = (text: string, x: number, w: number, o: { b?: boolean; right?: boolean; color?: ReturnType<typeof rgb>; size?: number } = {}) => {
      const f = o.b ? bold : font;
      const size = o.size ?? 8.5;
      const t = fit(safe(text), f, size, w - 8);
      const tx = o.right ? x + w - 4 - f.widthOfTextAtSize(t, size) : x + 4;
      page.drawText(t, { x: tx, y: y - ROW_H + 5, size, font: f, color: o.color ?? TEXT });
    };
    const numCell = (v: number | null, x: number, w: number, b = false) => {
      if (v == null) cell("-", x, w, { right: true, color: MUTED });
      else cell(v.toFixed(1), x, w, { right: true, b, color: v < 50 ? RED : TEXT });
    };
    const roomForRow = () => y - ROW_H > MARGIN + FOOT;

    drawHead();
    r.rows.forEach((s, i) => {
      if (!roomForRow()) {
        page = addPage();
        y = PAGE_H - MARGIN;
        drawTitleBlock(true);
        drawHead();
      }
      if (i % 2 === 1) page.drawRectangle({ x: MARGIN, y: y - ROW_H, width: tableW, height: ROW_H, color: STRIPE });
      cell(s.position ? ordinal(s.position) : "-", MARGIN, POS);
      cell(s.admissionNo, MARGIN + POS, ADM, { size: 8 });
      cell(s.name, MARGIN + POS + ADM, NAME);
      cols.forEach((c, ci) => numCell(s.cells[c.key] ?? null, MARGIN + POS + ADM + NAME + ci * colW, colW));
      numCell(s.average, MARGIN + POS + ADM + NAME + cols.length * colW, AVG, true);
      page.drawLine({ start: { x: MARGIN, y: y - ROW_H }, end: { x: MARGIN + tableW, y: y - ROW_H }, thickness: 0.4, color: LINE });
      y -= ROW_H;
    });

    // The class-average row, and a note on how to read the figures.
    if (!roomForRow()) {
      page = addPage();
      y = PAGE_H - MARGIN;
      drawTitleBlock(true);
    }
    page.drawRectangle({ x: MARGIN, y: y - ROW_H - 1, width: tableW, height: ROW_H + 1, color: AVG_FILL });
    cell("Class average", MARGIN + POS + ADM, NAME, { b: true });
    cols.forEach((c, ci) => numCell(c.classAverage, MARGIN + POS + ADM + NAME + ci * colW, colW, true));
    if (gi === groups.length - 1) numCell(r.classAverage, MARGIN + POS + ADM + NAME + cols.length * colW, AVG, true);
    y -= ROW_H + 8;
    if (y > MARGIN + FOOT + 10) {
      page.drawText("Figures are percentages. Marks below 50 are shown in red. A dash means the student has no result for that column.", { x: MARGIN, y: y - 8, size: 7.5, font, color: MUTED });
    }
  });

  // ---- Footers (need the final page count).
  const total = pages.length;
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: MARGIN, y: MARGIN + 16 }, end: { x: PAGE_W - MARGIN, y: MARGIN + 16 }, thickness: 0.4, color: LINE });
    p.drawText(safe(`Generated ${when(r.generatedAt)}  |  Peculiar CBT`), { x: MARGIN, y: MARGIN + 4, size: 7.5, font, color: MUTED });
    const pn = `Page ${i + 1} of ${total}`;
    p.drawText(pn, { x: PAGE_W - MARGIN - font.widthOfTextAtSize(pn, 7.5), y: MARGIN + 4, size: 7.5, font, color: MUTED });
  });

  return doc.save();
}
