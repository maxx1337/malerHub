/**
 * Aufräumschritte, die nicht bei jedem Job-Lauf nötig sind (z. B. den Speicher eines Betriebs nach
 * verwaisten Dateien durchsuchen): höchstens einmal in 24 Stunden je Speicher und Schlüssel. Nur im
 * Arbeitsspeicher (eine Instanz, docs/operations.md), nach einem Neustart läuft der Schritt sofort.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const lastRuns = new WeakMap<object, Map<string, number>>();

export function dailyDue(scope: object, key: string, now: Date): boolean {
  const last = lastRuns.get(scope)?.get(key);
  return last === undefined || now.getTime() - last >= DAY_MS;
}

/** Erst nach einem vollständigen Durchlauf vermerken: nach einem Fehler folgt der nächste Versuch gleich. */
export function markDailyDone(scope: object, key: string, now: Date): void {
  const runs = lastRuns.get(scope) ?? new Map<string, number>();
  runs.set(key, now.getTime());
  lastRuns.set(scope, runs);
}

/** Beim nächsten Lauf wieder durchsuchen (z. B. weil eine Datei nicht gelöscht werden konnte). */
export function forgetDaily(scope: object, key: string): void {
  lastRuns.get(scope)?.delete(key);
}
