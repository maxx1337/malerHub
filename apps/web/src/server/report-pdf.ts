import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, rgb } from "pdf-lib";

/**
 * Baustein für Berichte als PDF (Muster „Bericht/PDF“, docs/qualitaet.md). Eingebaut:
 * A4 quer, Kopf mit Titel und Stand, Tabellenkopf auf jeder Seite, Zeilen abwechselnd hinterlegt,
 * Fuß mit Hinweis links und „Seite X von Y“ rechts, eingebettete Schrift, Metadaten. Optional ein
 * Briefkopf des Betriebs auf der ersten Seite (Logo links, Name und Kontaktdaten rechts, Linie).
 *
 * Aufgeteilt in `layoutReport` (rein, testbar: was steht wo) und `buildTableReport` (zeichnet).
 * Schrift: Noto Sans (SIL OFL), auf lateinische Zeichen zugeschnitten (`assets/fonts/README.md`).
 */
export interface ReportFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

export interface Letterhead {
  name: string;
  /** Anschrift, Telefon, E-Mail: eine Zeile je Angabe. */
  lines: readonly string[];
  /** PNG mit Maßen in Pixeln. */
  logo?: { data: Uint8Array; width: number; height: number };
}

export interface ReportInput {
  letterhead?: Letterhead;
  title: string;
  /** Zeile unter dem Titel, z. B. Betrieb, Stand, Filter. */
  subtitle: string;
  columns: readonly { title: string; width: number }[];
  rows: readonly (readonly string[])[];
  /** Text, wenn es keine Zeilen gibt. */
  emptyText: string;
  /** Hinweis im Fuß jeder Seite (links). */
  footnote: string;
}

export type ReportOp =
  | { kind: "text"; text: string; x: number; y: number; size: number; bold?: boolean; muted?: boolean }
  | { kind: "stripe"; x: number; y: number; width: number; height: number }
  | { kind: "rule"; x: number; y: number; width: number }
  | { kind: "logo"; x: number; y: number; width: number; height: number };

/** Breite eines Textes in Punkt. */
export type Measure = (text: string, size: number, bold: boolean) => number;

export const PAGE: [number, number] = [841.89, 595.28];
export const MARGIN = 40;
const ROW_HEIGHT = 16;
const BODY_SIZE = 9;
const FOOT_SIZE = 8;
const LOGO_MAX = { width: 200, height: 52 };

export const pageLabel = (page: number, pages: number) => `Seite ${page} von ${pages}`;

function fit(text: string, size: number, width: number, measure: Measure, bold = false): string {
  if (measure(text, size, bold) <= width) return text;
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`, size, bold) > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** Was auf welcher Seite steht. Eine Liste von Zeichenbefehlen je Seite. */
export function layoutReport(input: ReportInput, measure: Measure): ReportOp[][] {
  const [width, height] = PAGE;
  const contentWidth = width - 2 * MARGIN;
  const pages: ReportOp[][] = [];
  let ops: ReportOp[] = [];
  let y = height - MARGIN;

  const tableHead = () => {
    let x = MARGIN;
    for (const col of input.columns) {
      ops.push({
        kind: "text",
        text: fit(col.title, BODY_SIZE, col.width - 6, measure, true),
        x,
        y,
        size: BODY_SIZE,
        bold: true,
      });
      x += col.width;
    }
    y -= 6;
    ops.push({ kind: "rule", x: MARGIN, y, width: contentWidth });
    y -= 14;
  };
  const newPage = () => {
    ops = [];
    pages.push(ops);
    y = height - MARGIN;
  };

  newPage();
  if (input.letterhead) {
    const { name, lines, logo } = input.letterhead;
    const top = y + 10;
    let logoHeight = 0;
    if (logo) {
      const scale = Math.min(LOGO_MAX.width / logo.width, LOGO_MAX.height / logo.height);
      logoHeight = logo.height * scale;
      ops.push({
        kind: "logo",
        x: MARGIN,
        y: top - logoHeight,
        width: logo.width * scale,
        height: logoHeight,
      });
    }
    const maxWidth = contentWidth - LOGO_MAX.width - 24;
    let textY = y;
    [name, ...lines].forEach((line, i) => {
      const bold = i === 0;
      const text = fit(line, 10, maxWidth, measure, bold);
      ops.push({ kind: "text", text, x: width - MARGIN - measure(text, 10, bold), y: textY, size: 10, bold });
      textY -= 14;
    });
    y = Math.min(textY, top - logoHeight - 8);
    ops.push({ kind: "rule", x: MARGIN, y, width: contentWidth });
    y -= 30;
  }
  ops.push({ kind: "text", text: input.title, x: MARGIN, y, size: 18, bold: true });
  y -= 22;
  ops.push({ kind: "text", text: input.subtitle, x: MARGIN, y, size: 10, muted: true });
  y -= 26;
  tableHead();

  if (input.rows.length === 0) {
    ops.push({ kind: "text", text: input.emptyText, x: MARGIN, y, size: 10 });
  }
  input.rows.forEach((row, index) => {
    if (y < MARGIN + 30) {
      newPage();
      tableHead();
    }
    // Jede zweite Zeile hinterlegt, damit Zeilen auf Papier unterscheidbar bleiben.
    if (index % 2 === 1) {
      ops.push({ kind: "stripe", x: MARGIN - 4, y: y - 4, width: contentWidth + 8, height: ROW_HEIGHT });
    }
    let x = MARGIN;
    row.forEach((cell, i) => {
      const colWidth = input.columns[i]?.width ?? 80;
      ops.push({ kind: "text", text: fit(cell, BODY_SIZE, colWidth - 6, measure), x, y, size: BODY_SIZE });
      x += colWidth;
    });
    y -= ROW_HEIGHT;
  });

  // Fuß: Hinweis links, Seitenzahl rechtsbündig am Rand.
  pages.forEach((pageOps, i) => {
    const label = pageLabel(i + 1, pages.length);
    const labelWidth = measure(label, FOOT_SIZE, false);
    const footY = MARGIN / 2;
    pageOps.push({
      kind: "text",
      text: fit(input.footnote, FOOT_SIZE, contentWidth - labelWidth - 24, measure),
      x: MARGIN,
      y: footY,
      size: FOOT_SIZE,
      muted: true,
    });
    pageOps.push({
      kind: "text",
      text: label,
      x: width - MARGIN - labelWidth,
      y: footY,
      size: FOOT_SIZE,
      muted: true,
    });
  });
  return pages;
}

export async function buildTableReport(input: ReportInput & { fonts: ReportFonts }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(input.title);
  doc.setCreator("MalerHub");
  doc.setProducer("MalerHub");
  // Ohne Teilmenge beim Einbetten: das Subsetting von @pdf-lib/fontkit erzeugt mit Noto Sans eine
  // kaputte Schriftdatei, Viewer zeigen dann nur einzelne Buchstaben. Klein bleibt das PDF, weil die
  // Schriftdateien selbst schon zugeschnitten sind.
  const regular = await doc.embedFont(input.fonts.regular, { subset: false });
  const bold = await doc.embedFont(input.fonts.bold, { subset: false });
  const font = (isBold: boolean): PDFFont => (isBold ? bold : regular);
  const measure: Measure = (text, size, isBold) => font(isBold).widthOfTextAtSize(text, size);
  const grey = rgb(0.35, 0.35, 0.35);
  const stripe = rgb(0.94, 0.94, 0.94);

  const logo = input.letterhead?.logo && (await doc.embedPng(input.letterhead.logo.data));

  for (const ops of layoutReport(input, measure)) {
    const page = doc.addPage(PAGE);
    for (const op of ops) {
      if (op.kind === "logo") {
        if (logo) page.drawImage(logo, { x: op.x, y: op.y, width: op.width, height: op.height });
      } else if (op.kind === "stripe") page.drawRectangle({ ...op, color: stripe });
      else if (op.kind === "rule")
        page.drawLine({
          start: { x: op.x, y: op.y },
          end: { x: op.x + op.width, y: op.y },
          thickness: 0.5,
          color: grey,
        });
      else
        page.drawText(op.text, {
          x: op.x,
          y: op.y,
          size: op.size,
          font: font(op.bold ?? false),
          ...(op.muted && { color: grey }),
        });
    }
  }
  return doc.save();
}

let cachedFonts: Promise<ReportFonts> | undefined;

/** Schriften aus `apps/web/assets/fonts`, einmal je Prozess gelesen. */
export function loadReportFonts(): Promise<ReportFonts> {
  const dir = join(process.cwd(), "assets", "fonts");
  cachedFonts ??= Promise.all([
    readFile(join(dir, "NotoSans-Regular.ttf")),
    readFile(join(dir, "NotoSans-Bold.ttf")),
  ]).then(([regular, bold]) => ({ regular, bold }));
  return cachedFonts;
}

/** Dateiname mit Datum, z. B. `fuehrerscheinkontrolle-2026-12-17.pdf`. */
export const reportFileName = (slug: string, day: string) => `${slug}-${day}.pdf`;
