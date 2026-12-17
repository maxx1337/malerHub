import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, rgb } from "pdf-lib";
import { formatDay, intervalLabel, STATE_LABEL } from "./domain";
import type { OverviewRow } from "./service";

/**
 * PDF-Nachweis der Führerscheinkontrollen (Halterhaftung). Enthält nur die gespeicherten
 * Nachweisdaten (keine Fotos). Schrift: Noto Sans (SIL OFL), im Repo schon auf lateinische Zeichen
 * zugeschnitten (Basic Latin, Latin-1, Latin Extended-A, typografische Satzzeichen; Anleitung in
 * `assets/fonts/README.md`) und vollständig eingebettet. Namen wie ł, ş, ć, ő erscheinen korrekt.
 */
export interface ReportFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

const A4_LANDSCAPE: [number, number] = [841.89, 595.28];
const MARGIN = 40;
const COLUMNS = [
  { title: "Name", width: 170 },
  { title: "Nötige Klassen", width: 95 },
  { title: "Geprüfte Klassen", width: 110 },
  { title: "Gültig bis", width: 75 },
  { title: "Geprüft am", width: 75 },
  { title: "Prüfer", width: 130 },
  { title: "Status", width: 105 },
] as const;

function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let cut = text;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}…`, size) > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export function rowCells(row: OverviewRow): string[] {
  const a = row.latestApproved;
  const status = row.state === "none" ? "keine Kontrolle" : STATE_LABEL[row.state];
  return [
    row.displayName + (row.active ? "" : " (gesperrt)"),
    row.requiredClasses.join(", "),
    a ? a.licenseClasses.join(", ") : "–",
    a ? (a.licenseExpiresOn ? formatDay(a.licenseExpiresOn) : "unbefristet") : "–",
    a ? formatDay(a.checkedOn) : "–",
    a?.reviewerName ?? "–",
    status + (row.missingClasses.length > 0 ? ` (fehlt: ${row.missingClasses.join(", ")})` : ""),
  ];
}

export async function buildReportPdf(input: {
  tenantName: string;
  generatedOn: string;
  intervalMonths: number;
  rows: OverviewRow[];
  fonts: ReportFonts;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle("Nachweis Führerscheinkontrolle");
  doc.setCreator("MalerHub");
  doc.setProducer("MalerHub");
  // Ohne Teilmenge beim Einbetten: das Subsetting von @pdf-lib/fontkit erzeugt mit Noto Sans eine
  // kaputte Schriftdatei, Viewer zeigen dann nur einzelne Buchstaben. Klein bleibt das PDF, weil die
  // Schriftdateien selbst schon zugeschnitten sind.
  const regular = await doc.embedFont(input.fonts.regular, { subset: false });
  const bold = await doc.embedFont(input.fonts.bold, { subset: false });
  const grey = rgb(0.35, 0.35, 0.35);

  let page = doc.addPage(A4_LANDSCAPE);
  let y = A4_LANDSCAPE[1] - MARGIN;
  const header = () => {
    let x = MARGIN;
    for (const col of COLUMNS) {
      page.drawText(col.title, { x, y, size: 9, font: bold });
      x += col.width;
    }
    y -= 6;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: A4_LANDSCAPE[0] - MARGIN, y },
      thickness: 0.5,
      color: grey,
    });
    y -= 14;
  };

  page.drawText("Nachweis Führerscheinkontrolle", { x: MARGIN, y, size: 18, font: bold });
  y -= 22;
  page.drawText(
    `${input.tenantName} · Stand ${formatDay(input.generatedOn)} · ${intervalLabel(input.intervalMonths)}`,
    { x: MARGIN, y, size: 10, font: regular, color: grey },
  );
  y -= 26;
  header();

  if (input.rows.length === 0) {
    page.drawText("Keine Fahrer eingetragen.", { x: MARGIN, y, size: 10, font: regular });
  }
  for (const row of input.rows) {
    if (y < MARGIN + 30) {
      page = doc.addPage(A4_LANDSCAPE);
      y = A4_LANDSCAPE[1] - MARGIN;
      header();
    }
    let x = MARGIN;
    rowCells(row).forEach((cell, i) => {
      const width = COLUMNS[i]?.width ?? 80;
      page.drawText(fit(cell, regular, 9, width - 6), { x, y, size: 9, font: regular });
      x += width;
    });
    y -= 16;
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(
      `Fotos werden nach der Prüfung gelöscht; gespeichert sind nur Prüfdatum, Prüfer, Klassen, Ablaufdatum und Ergebnis. Seite ${i + 1} von ${pages.length}`,
      { x: MARGIN, y: MARGIN / 2, size: 8, font: regular, color: grey },
    );
  });
  return doc.save();
}
