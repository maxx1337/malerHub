import { buildTableReport, type Letterhead, type ReportFonts } from "@/server/report-pdf";
import { formatDay, intervalLabel, STATE_LABEL } from "./domain";
import type { OverviewRow } from "./service";

/**
 * PDF-Nachweis der Führerscheinkontrollen (Halterhaftung). Enthält nur die gespeicherten
 * Nachweisdaten (keine Fotos). Aufbau (Kopf, Fuß mit Seitenzahl, Zeilenstreifen, Schrift) kommt aus
 * dem Baustein `server/report-pdf.ts`.
 */
export type { ReportFonts };

const COLUMNS = [
  { title: "Name", width: 170 },
  { title: "Nötige Klassen", width: 95 },
  { title: "Geprüfte Klassen", width: 110 },
  { title: "Gültig bis", width: 75 },
  { title: "Geprüft am", width: 75 },
  { title: "Prüfer", width: 130 },
  { title: "Status", width: 105 },
] as const;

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

export function buildReportPdf(input: {
  tenantName: string;
  generatedOn: string;
  intervalMonths: number;
  rows: OverviewRow[];
  fonts: ReportFonts;
  letterhead?: Letterhead;
}): Promise<Uint8Array> {
  return buildTableReport({
    title: "Nachweis Führerscheinkontrolle",
    subtitle: `${input.tenantName} · Stand ${formatDay(input.generatedOn)} · ${intervalLabel(input.intervalMonths)}`,
    columns: COLUMNS,
    rows: input.rows.map(rowCells),
    emptyText: "Keine Fahrer eingetragen.",
    footnote:
      "Fotos werden nach der Prüfung gelöscht; gespeichert sind nur Prüfdatum, Prüfer, Klassen, Ablaufdatum und Ergebnis.",
    fonts: input.fonts,
    letterhead: input.letterhead,
  });
}
