import { formatDay, today } from "./domain";
import type { OverviewRow } from "./service";

export const OVERVIEW_FILTERS = ["alle", "handeln"] as const;
export type OverviewFilter = (typeof OVERVIEW_FILTERS)[number];
export const OVERVIEW_SORTS = ["name", "klassen", "stand", "geprueft", "gueltig"] as const;
export type OverviewSort = (typeof OVERVIEW_SORTS)[number];

export const isOverviewFilter = (v: unknown): v is OverviewFilter =>
  OVERVIEW_FILTERS.includes(v as OverviewFilter);
export const isOverviewSort = (v: unknown): v is OverviewSort => OVERVIEW_SORTS.includes(v as OverviewSort);

/** Braucht jemand im Büro etwas zu tun oder ist der Nachweis in Gefahr? */
export function needsAttention(row: OverviewRow): boolean {
  return row.state !== "approved" || row.expiresSoon || row.missingClasses.length > 0;
}

/**
 * Stand für die Plakette: Ein abgelaufener Führerschein ohne laufende Kontrolle heißt nicht
 * „geprüft“. Läuft schon eine neue Kontrolle, zählt deren Stand (der Ablauf steht als Grund dabei).
 */
export function chipState(
  row: Pick<OverviewRow, "state" | "latestApproved">,
  day: string = today(),
): OverviewRow["state"] | "expired" {
  const expires = row.latestApproved?.licenseExpiresOn;
  return row.state === "approved" && expires && expires < day ? "expired" : row.state;
}

/** Kurzes Problem für die Plakette, wenn „Geprüft“ allein in die Irre führen würde. */
export function issueLabel(row: Pick<OverviewRow, "missingClasses" | "expiresSoon">): string | undefined {
  if (row.missingClasses.length > 0) return row.missingClasses.length > 1 ? "Klassen fehlen" : "Klasse fehlt";
  return row.expiresSoon ? "Läuft bald ab" : undefined;
}

/**
 * Konkreter Grund neben dem Namen, zusätzlich zum Stand: welche Klasse fehlt (auch nach erfolgter
 * Prüfung) und wann der Führerschein abläuft. Der Stand selbst steht im Chip daneben.
 */
export function attentionReasons(
  row: Pick<OverviewRow, "missingClasses" | "expiresSoon" | "latestApproved">,
  day: string = today(),
): string[] {
  const reasons: string[] = [];
  const missing = row.missingClasses;
  if (missing.length === 1) reasons.push(`Klasse ${missing[0]} fehlt`);
  if (missing.length > 1) reasons.push(`Klassen ${missing.join(", ")} fehlen`);
  const expires = row.latestApproved?.licenseExpiresOn;
  if (row.expiresSoon && expires) {
    reasons.push(expires < day ? `Abgelaufen am ${formatDay(expires)}` : `Läuft am ${formatDay(expires)} ab`);
  }
  return reasons;
}

/**
 * Grund zum Stand, wo der Chip allein nicht reicht: nie geprüft, seit wann Fotos fehlen, und ob es
 * eine neue Kontrolle nach einer früheren Prüfung ist. Eingereicht (Aktion „Fotos prüfen“) und
 * abgelehnt (Chip nennt den Grund) brauchen keinen.
 */
export function stateReason(row: Pick<OverviewRow, "state" | "openSince" | "latestApproved">): string | null {
  if (row.state === "none") return "Noch nie geprüft";
  if ((row.state === "open" || row.state === "overdue") && row.openSince) {
    const missing = `Fotos fehlen seit ${formatDay(today(row.openSince))}`;
    return row.latestApproved ? `Neue Kontrolle fällig, ${missing}` : missing;
  }
  return null;
}

/** Reihenfolge der Spalte „Stand“: was am dringendsten zu tun ist, zuerst. */
const STATE_ORDER: Record<OverviewRow["state"], number> = {
  overdue: 0,
  none: 1,
  open: 2,
  rejected: 3,
  submitted: 4,
  approved: 5,
};

/** Datum ohne Wert (unbefristet, nie geprüft) kommt bei aufsteigender Sortierung ans Ende. */
const key = (row: OverviewRow, sort: OverviewSort): string | null => {
  if (sort === "gueltig") return row.latestApproved?.licenseExpiresOn ?? null;
  if (sort === "geprueft") return row.latestApproved?.checkedOn ?? null;
  if (sort === "stand") return String(STATE_ORDER[row.state]);
  if (sort === "klassen") return row.requiredClasses.join(", ");
  return row.displayName.toLocaleLowerCase("de-DE");
};

export function viewOverview(
  rows: OverviewRow[],
  opts: { filter?: OverviewFilter; sort?: OverviewSort; descending?: boolean },
): OverviewRow[] {
  const sort = opts.sort ?? "name";
  const filtered = opts.filter === "handeln" ? rows.filter(needsAttention) : rows;
  const sign = opts.descending ? -1 : 1;
  return [...filtered].sort((a, b) => {
    const ka = key(a, sort);
    const kb = key(b, sort);
    if (ka === kb) return a.displayName.localeCompare(b.displayName, "de-DE");
    if (ka === null) return 1;
    if (kb === null) return -1;
    return ka < kb ? -sign : sign;
  });
}
