// Nur Typ-Import: domain.ts wird auch im Browser geladen (kein Datenbank-Code im Client-Bundle).
import type { ReportKind, ReportStatus } from "@malerhub/db";
import * as z from "zod";

/** Reine Fachlogik der Meldungen (ohne Datenbank, testbar). */
export const MODULE_ID = "reports";

/** Ziel der Outbox (eine Meldung = ein Upload, Foto optional). */
export const REPORT_UPLOAD_URL = "/api/meldungen";

/** Arten wie in `reports.kind` (Gleichheit prüft reports.test.ts). */
export const REPORT_KINDS = [
  "material",
  "defect",
  "damage",
  "concern",
  "obstruction",
  "extra",
  "other",
] as const satisfies readonly ReportKind[];

export const KIND_LABEL: Record<ReportKind, string> = {
  material: "Material fehlt",
  defect: "Mangel",
  damage: "Schaden",
  concern: "Bedenken",
  obstruction: "Behinderung",
  extra: "Zusatzleistung",
  other: "Sonstiges",
};

export const KIND_HINT: Record<ReportKind, string> = {
  material: "z. B. Farbe, Werkzeug oder Abdeckmaterial fehlt",
  defect: "z. B. Risse, Fehlstellen, Nacharbeit nötig",
  damage: "z. B. etwas ist kaputt gegangen oder verschmutzt",
  concern: "Untergrund oder Vorarbeit eines anderen Gewerks nicht in Ordnung. Vor dem Weiterarbeiten melden.",
  obstruction:
    "Ich kann nicht oder nur eingeschränkt arbeiten, z. B. kein Zugang, kein Strom, anderes Gewerk im Weg.",
  extra: "Kunde wünscht mehr oder etwas anderes als beauftragt. Vor dem Ausführen melden.",
  other: "alles andere für das Büro",
};

/** Arten mit Anzeigepflicht gegenüber dem Auftraggeber (VOB/B): das Büro muss zeitnah schriftlich handeln. */
export const NOTICE_KINDS: readonly ReportKind[] = ["concern", "obstruction", "extra"];

export const NOTICE_HINT: Partial<Record<ReportKind, string>> = {
  concern: "Frist beachten: Bedenken dem Auftraggeber zeitnah schriftlich anzeigen (VOB/B).",
  obstruction: "Frist beachten: Behinderung dem Auftraggeber zeitnah schriftlich anzeigen (VOB/B).",
  extra: "Frist beachten: Zusatzleistung vor der Ausführung mit dem Auftraggeber schriftlich klären (VOB/B).",
};

export const STATUS_LABEL: Record<ReportStatus, string> = {
  open: "Offen",
  in_progress: "In Arbeit",
  done: "Erledigt",
};

/** Erlaubte Übergänge (Ziel je Ausgangsstatus). */
export const STATUS_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  open: ["in_progress", "done"],
  in_progress: ["done", "open"],
  done: ["open"],
};

/** `%`, `_` und `\` in Suchtexten wörtlich nehmen (ilike-Muster). */
export const escapeLike = (v: string): string => v.replace(/[\\%_]/g, (c) => `\\${c}`);

export const MAX_TEXT_LENGTH = 1000;

/**
 * Erledigte Meldungen werden nach dieser Frist samt Foto gelöscht (docs/privacy.md).
 * Offene Meldungen bleiben, bis das Büro sie erledigt.
 */
export const DONE_RETENTION_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ab wann eine erledigte Meldung gelöscht wird. */
export const deleteDoneBefore = (now: Date): Date => new Date(now.getTime() - DONE_RETENTION_DAYS * DAY_MS);

/** Felder einer neuen Meldung (aus dem Outbox-Formular, alles Text). */
export const reportInput = z.object({
  kind: z.enum(REPORT_KINDS),
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  /** Leer = ohne Baustelle (z. B. Lager). */
  siteId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
});
export type ReportInput = z.infer<typeof reportInput>;

export const MAX_REPLY_LENGTH = 500;

export const statusInput = z.object({
  reportId: z.uuid(),
  status: z.enum(["open", "in_progress", "done"]),
  /** Antwort an die meldende Person beim Erledigen (freiwillig, leer = keine). */
  reply: z
    .string()
    .trim()
    .max(MAX_REPLY_LENGTH, `Antwort höchstens ${MAX_REPLY_LENGTH} Zeichen.`)
    .optional()
    .transform((v) => (v ? v : null)),
});

export function formatDateTime(date: Date): string {
  return date.toLocaleString("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
