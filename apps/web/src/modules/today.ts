/**
 * „Heute“ auf der Startseite: was diese Person jetzt tun sollte, je Rolle und Modul.
 * Nur Anzahlen und eigene Aufgaben, keine Auswertung pro Person (AGENTS.md).
 */
export interface TodayTask {
  /** Stabil je Aufgabe (React-Key, Tests). */
  id: string;
  title: string;
  detail?: string;
  href: string;
  /** `action`: die Person muss etwas tun. `info`: Stand zum Wissen (z. B. Geschäftsführung). */
  kind: "action" | "info";
}

/** Zahl mit Einzahl/Mehrzahl: `counted(1, "Meldung", "Meldungen")` → „1 Meldung“. */
export function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Aufgaben zuerst, dann Infos; innerhalb gleicher Art bleibt die Reihenfolge der Quellen. */
export function sortTasks(tasks: TodayTask[]): TodayTask[] {
  return [...tasks.filter((t) => t.kind === "action"), ...tasks.filter((t) => t.kind === "info")];
}
