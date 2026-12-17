// Nur Typ-Import: domain.ts wird auch im Browser geladen (kein Datenbank-Code im Client-Bundle).
import type { ReportKind } from "@malerhub/db";
import * as z from "zod";

/** Reine Fachlogik der Meldungen (ohne Datenbank, testbar). */
export const MODULE_ID = "reports";

/** Ziel der Outbox (eine Meldung = ein Upload, Foto optional). */
export const REPORT_UPLOAD_URL = "/api/meldungen";

/** Arten wie in `reports.kind` (Gleichheit prüft reports.test.ts). */
export const REPORT_KINDS = [
  "defect",
  "damage",
  "material",
  "other",
] as const satisfies readonly ReportKind[];

export const KIND_LABEL: Record<ReportKind, string> = {
  defect: "Mangel",
  damage: "Schaden",
  material: "Material fehlt",
  other: "Sonstiges",
};

export const KIND_HINT: Record<ReportKind, string> = {
  defect: "z. B. Untergrund feucht, Risse, Vorarbeiten fehlen",
  damage: "z. B. etwas ist kaputt gegangen oder verschmutzt",
  material: "z. B. Farbe, Werkzeug oder Abdeckmaterial fehlt",
  other: "alles andere für das Büro",
};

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
  done: z.boolean(),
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
