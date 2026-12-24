import type { ReportKind } from "@malerhub/db";

/**
 * „Heute“ auf der Startseite: was diese Person jetzt tun sollte, je Rolle und Modul.
 * Nur Anzahlen und eigene Aufgaben, keine Auswertung pro Person (AGENTS.md).
 */
/** Bereich auf „Heute“, in dem die Aufgabe steht. */
export type TodayArea = "imports" | "reports" | "license" | "training" | "announcements";

/** Echter Eintrag als Vorschau. Nie Namen von Personen und keine Meldungstexte. */
export interface TodayEntry {
  id: string;
  title: string;
  detail?: string;
  href: string;
  /** Art der Meldung, für das Icon. */
  report?: ReportKind;
  /** Angehefteter Aushang. */
  pinned?: boolean;
}

/** So viele Einträge zeigt die Vorschau je Bereich höchstens. */
export const TODAY_PREVIEW = 3;

export interface TodayTask {
  /** Stabil je Aufgabe (React-Key, Tests). */
  id: string;
  area: TodayArea;
  title: string;
  /** Kürzer, wenn die Überschrift des Bereichs schon darüber steht. */
  short?: string;
  detail?: string;
  href: string;
  entries?: TodayEntry[];
  /** `action`: die Person muss etwas tun. `info`: Stand zum Wissen (z. B. Geschäftsführung). */
  kind: "action" | "info";
}

/** Zahl mit Einzahl/Mehrzahl: `counted(1, "Meldung", "Meldungen")` → „1 Meldung“. */
export function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Aufgaben zuerst, dann Infos; innerhalb gleicher Art bleibt die Reihenfolge der Quellen. */
export function sortTasks<T extends Pick<TodayTask, "kind">>(tasks: T[]): T[] {
  return [...tasks.filter((t) => t.kind === "action"), ...tasks.filter((t) => t.kind === "info")];
}

const dayFormat = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Berlin",
});

/** „Dienstag, 22. Dezember 2026“, immer nach deutscher Zeit. */
export const todayLabel = (now = new Date()): string => dayFormat.format(now);
