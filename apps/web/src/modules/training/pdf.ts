import { berlinDay } from "@malerhub/shared/berlin";
import { markdownToText } from "@/lib/markdown-text";
import {
  buildTableReport,
  type Letterhead,
  type ReportCell,
  type ReportFonts,
  type ReportImage,
} from "@/server/report-pdf";
import { formatDay, retainUntil } from "./domain";
import type { TrainingRow } from "./queries";
import type { exportRecord } from "./service";
import { STATE_LABEL } from "./view";

/** PDFs der Unterweisungen: Übersicht, einzelner Nachweis, Liste zum Unterschreiben auf Papier. */

interface Base {
  tenantName: string;
  generatedOn: string;
  fonts: ReportFonts;
  letterhead?: Letterhead;
}

const day = (value: Date | null) => (value ? formatDay(berlinDay(value)) : "–");

export function buildOverviewPdf({ rows, ...base }: Base & { rows: TrainingRow[] }): Promise<Uint8Array> {
  return buildTableReport({
    ...base,
    title: "Übersicht Unterweisungen",
    subtitle: `${base.tenantName} · Stand ${formatDay(base.generatedOn)}`,
    columns: [
      { title: "Name", width: 190 },
      { title: "Thema", width: 230 },
      { title: "Zuletzt unterschrieben", width: 120 },
      { title: "Nächster Termin", width: 95 },
      { title: "Stand", width: 125 },
    ],
    rows: rows.map((r) => [
      r.displayName + (r.active ? "" : " (gesperrt)"),
      r.title,
      day(r.last?.signedAt ?? null),
      formatDay(r.dueOn),
      r.overdue ? "überfällig" : STATE_LABEL[r.state],
    ]),
    emptyText: "Keine Unterweisungen zugewiesen.",
    footnote: "Gespeichert ist nur, dass die Lernkontrolle bestanden wurde, keine Punkte und keine Versuche.",
  });
}

/** Maße stehen im PNG-Kopf (IHDR) an fester Stelle. */
export function signatureImage(base64: string): ReportImage {
  const png = Buffer.from(base64, "base64");
  return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

export function recordRows(record: NonNullable<Awaited<ReturnType<typeof exportRecord>>>): ReportCell[][] {
  return [
    ["Name", record.displayName],
    ["Thema", record.title],
    [record.kind === "quiz" ? "Quiz bestanden am" : "Lernpaket abgeschlossen am", day(record.passedAt)],
    ...(record.talkOn
      ? [["Gespräch am", `${formatDay(record.talkOn)}, unterwiesen durch ${record.instructorName}`]]
      : []),
    ["Unterschrieben am", day(record.signedAt)],
    [
      "Unterschrift",
      record.signatureKind === "drawn" && record.signaturePng
        ? signatureImage(record.signaturePng)
        : "In der App mit persönlicher Anmeldung bestätigt",
    ],
    ...(record.paperRequired
      ? [
          [
            "Liste auf Papier",
            record.paperFiledOn ? `abgelegt am ${formatDay(record.paperFiledOn)}` : "noch nicht abgelegt",
          ],
        ]
      : []),
    ...(record.cancelledAt ? [["Storniert am", day(record.cancelledAt)]] : []),
  ];
}

export function buildRecordPdf({
  record,
  ...base
}: Omit<Base, "tenantName"> & {
  record: NonNullable<Awaited<ReturnType<typeof exportRecord>>>;
}): Promise<Uint8Array> {
  return buildTableReport({
    ...base,
    title: record.cancelledAt ? "Unterweisungsnachweis (storniert)" : "Unterweisungsnachweis",
    subtitle: `${record.tenantName} · erstellt am ${formatDay(base.generatedOn)}`,
    columns: [
      { title: "Angabe", width: 190 },
      { title: "Inhalt", width: 570 },
    ],
    rows: recordRows(record),
    emptyText: "",
    outro: [
      "Ich wurde zu diesem Thema unterwiesen, habe den Inhalt verstanden und konnte Fragen stellen.",
      "Inhalt der Unterweisung:",
      markdownToText(record.body),
    ],
    footnote: `Aufbewahrung bis ${formatDay(retainUntil(berlinDay(record.signedAt)))}.`,
  });
}

export function buildSignatureListPdf({
  title,
  body,
  rows,
  ...base
}: Base & { title: string; body: string; rows: TrainingRow[] }): Promise<Uint8Array> {
  return buildTableReport({
    ...base,
    title: `Unterweisung: ${title}`,
    subtitle: `${base.tenantName} · Liste vom ${formatDay(base.generatedOn)}`,
    intro: [
      markdownToText(body),
      "Ich wurde zu diesem Thema unterwiesen, habe den Inhalt verstanden und konnte Fragen stellen.",
    ],
    columns: [
      { title: "Name", width: 250 },
      { title: "Datum", width: 130 },
      { title: "Unterschrift", width: 380 },
    ],
    rows: rows.map((r) => [r.displayName, "", ""]),
    rowHeight: 36,
    ruled: true,
    emptyText: "Für dieses Thema ist gerade niemand offen.",
    outro: [
      "",
      "Unterwiesen durch (Name, Datum, Unterschrift): ________________________________________________",
    ],
    footnote: "Unterschriebene Liste im Betrieb ablegen und in MalerHub als abgelegt eintragen.",
  });
}
