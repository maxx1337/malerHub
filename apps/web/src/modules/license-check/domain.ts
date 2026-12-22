import * as z from "zod";

/**
 * Reine Fachlogik der Führerscheinkontrolle (ohne Datenbank, testbar).
 * Datumswerte als `YYYY-MM-DD` (Kalendertag in deutscher Zeit).
 */
export const MODULE_ID = "license-check";

/** Fahrerlaubnisklassen (EU, FeV). */
export const LICENSE_CLASSES = [
  "AM",
  "A1",
  "A2",
  "A",
  "B",
  "BE",
  "B96",
  "C1",
  "C1E",
  "C",
  "CE",
  "D1",
  "D1E",
  "D",
  "DE",
  "L",
  "T",
] as const;
export type LicenseClass = (typeof LICENSE_CLASSES)[number];

export const TIME_ZONE = "Europe/Berlin";

export interface LicenseSettings {
  responsibleUserId: string | null;
  intervalMonths: number;
  firstReminderDays: number;
  secondReminderDays: number;
  escalationDays: number;
  expiryWarningDays: number;
}

export const DEFAULT_SETTINGS: LicenseSettings = {
  responsibleUserId: null,
  intervalMonths: 6,
  firstReminderDays: 3,
  secondReminderDays: 7,
  escalationDays: 10,
  expiryWarningDays: 30,
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Heutiger Kalendertag in deutscher Zeit. */
export function today(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(now);
}

/** Tag + n Monate (Monatsende wird gekappt: 31.08. + 6 Monate = 28./29.02.). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Ganze Tage seit `since` (Zeitpunkt). */
export const daysSince = (since: Date, now: Date) => Math.floor((now.getTime() - since.getTime()) / DAY_MS);

/** Deutsches Datum für die Anzeige: 2026-03-01 → 01.03.2026. */
export function formatDay(day: string | null | undefined): string {
  if (!day) return "–";
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}

/** Prüfzeitraum als Text: 1 → „Prüfung jeden Monat“, 6 → „Prüfung alle 6 Monate“. */
export const intervalLabel = (months: number) =>
  months === 1 ? "Prüfung jeden Monat" : `Prüfung alle ${months} Monate`;

export type CheckState = "open" | "rejected" | "submitted" | "approved" | "overdue";

export const STATE_LABEL: Record<CheckState, string> = {
  open: "Offen",
  rejected: "Abgelehnt – neue Fotos nötig",
  submitted: "Eingereicht",
  approved: "Geprüft",
  overdue: "Überfällig",
};

export interface CheckFacts {
  status: "open" | "approved";
  createdAt: Date;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  /** Vorhandene (nicht verworfene) Fotoseiten. */
  sides: ReadonlySet<"front" | "back">;
}

export const isSubmitted = (facts: Pick<CheckFacts, "sides">) =>
  facts.sides.has("front") && facts.sides.has("back");

/** Ab wann Fristen zählen: Anlage der Kontrolle, nach einer Ablehnung deren Zeitpunkt. */
export const deadlineStart = (c: { createdAt: Date; rejectedAt: Date | null }): Date =>
  c.rejectedAt && c.rejectedAt > c.createdAt ? c.rejectedAt : c.createdAt;

/**
 * Aufbewahrung geprüfter Kontrollen (docs/privacy.md): Eine Kontrolle belegt Fahrten bis höchstens
 * zum Ende ihres Prüfzeitraums. Strafverfolgung nach § 21 StVG verjährt nach 3 Jahren (§ 78 Abs. 3
 * Nr. 5 StGB), zivilrechtliche Ansprüche nach 3 Jahren zum Jahresende (§§ 195, 199 BGB). Daher:
 * löschen nach dem 31.12. des dritten Jahres nach Ende des Prüfzeitraums.
 */
export const RETENTION_YEARS = 3;

/** Letzter Tag der Aufbewahrung einer geprüften Kontrolle. */
export function retainUntil(checkedOn: string, intervalMonths: number): string {
  const coveredUntil = addMonths(checkedOn, intervalMonths);
  return `${Number(coveredUntil.slice(0, 4)) + RETENTION_YEARS}-12-31`;
}

/** Status für Anzeige und Übersicht. */
export function checkState(facts: CheckFacts, settings: LicenseSettings, now: Date): CheckState {
  if (facts.status === "approved") return "approved";
  if (isSubmitted(facts)) return "submitted";
  if (daysSince(deadlineStart(facts), now) >= settings.escalationDays) return "overdue";
  return facts.rejectionReason ? "rejected" : "open";
}

/**
 * Braucht die Person eine neue Kontrolle? Ja, wenn es noch keine geprüfte gibt, der Prüfzeitraum
 * seit der letzten Prüfung um ist oder der Führerschein laut letzter Prüfung abgelaufen ist.
 */
export function needsNewCheck(
  latestApproved: { checkedOn: string; licenseExpiresOn: string | null } | undefined,
  intervalMonths: number,
  day: string,
): boolean {
  if (!latestApproved) return true;
  if (addMonths(latestApproved.checkedOn, intervalMonths) <= day) return true;
  return latestApproved.licenseExpiresOn !== null && latestApproved.licenseExpiresOn < day;
}

/** Läuft der Führerschein innerhalb der Warnfrist ab (oder ist abgelaufen)? */
export function expiresSoon(licenseExpiresOn: string | null, warningDays: number, day: string): boolean {
  return licenseExpiresOn !== null && licenseExpiresOn <= addDays(day, warningDays);
}

/** Fehlen nötige Klassen? (z. B. benötigt BE, bestätigt nur B) */
export function missingClasses(required: readonly string[], confirmed: readonly string[]): string[] {
  return required.filter((c) => !confirmed.includes(c));
}

// --- Eingaben (Zod) ---

const licenseClass = z.enum(LICENSE_CLASSES);
const isoDay = z.iso.date();

export const driverInput = z.object({
  userId: z.uuid(),
  requiredClasses: z.array(licenseClass).min(1).max(LICENSE_CLASSES.length),
});

export const settingsInput = z.object({
  responsibleUserId: z.uuid().nullable(),
  intervalMonths: z.coerce.number().int().min(1).max(24),
});

export const approveInput = z.object({
  checkId: z.uuid(),
  licenseClasses: z.array(licenseClass).min(1).max(LICENSE_CLASSES.length),
  /** leer = unbefristet */
  licenseExpiresOn: isoDay.nullable(),
  /** Prüfdatum nicht in der Zukunft (sonst bliebe die nächste Kontrolle jahrelang aus). */
  checkedOn: isoDay.refine((d) => d <= today(), "Prüfdatum darf nicht in der Zukunft liegen."),
});

export const PHOTO_SIDES = ["front", "back"] as const;

export const rejectInput = z.object({
  checkId: z.uuid(),
  reason: z.string().trim().min(3).max(300),
  /** Welche Seiten neu fotografiert werden; die anderen Fotos bleiben für die nächste Prüfung. */
  sides: z
    .array(z.enum(PHOTO_SIDES))
    .min(1)
    .max(2)
    .default([...PHOTO_SIDES]),
});

export const photoInput = z.object({
  checkId: z.uuid(),
  side: z.enum(["front", "back"]),
});
