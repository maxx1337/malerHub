/**
 * Daten für die Offline-Erfassung von Meldungen auf dem Handy (ADR 0026). Gespeichert wird nur,
 * was das Formular ohne Netz braucht: ID und Vorname der angemeldeten Person, aktive Baustellen
 * (ID, Nummer und Name als Beschriftung, dazu nur „heute“ oder „nächste Tage“ eingeplant, keine
 * Termine) und der Zeitpunkt der letzten Aktualisierung.
 *
 * Eigene IndexedDB-Datenbank neben der Outbox (deren Format ist Vertrag und bleibt unverändert),
 * bewusst ohne Dexie: Das Modul ist klein genug, um auf jeder Seite geladen zu werden.
 */
import { berlinDay } from "@malerhub/shared/berlin";
import type { SiteOption } from "./domain";

export interface OfflineSnapshot {
  ownerId: string;
  firstName: string;
  sites: SiteOption[];
  savedAt: number;
}

/** Ab diesem Alter zeigt die Erfassungsseite keine Baustellen mehr (ADR 0026). */
export const OFFLINE_SITES_MAX_AGE_MS = 14 * 24 * 60 * 60_000;

export const OFFLINE_DB_NAME = "malerhub-offline";
const STORE = "snapshots";
const KEY = "reports";

type StoredSnapshot = OfflineSnapshot & { key: typeof KEY };

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  name: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest | undefined,
): Promise<T | undefined> {
  const db = await openDb(name);
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result as T | undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Vorname aus dem Anzeigenamen (erstes Wort), nur zur Anzeige „Wird gesendet als …“. */
export function firstNameOf(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? "";
}

/** Alles vollständig ersetzen (nie ergänzen): Bei jedem Online-Aufruf der Meldungen. */
export async function saveOfflineSnapshot(
  snapshot: Omit<OfflineSnapshot, "savedAt">,
  { name = OFFLINE_DB_NAME, now = Date.now }: { name?: string; now?: () => number } = {},
): Promise<void> {
  const stored: StoredSnapshot = {
    key: KEY,
    ownerId: snapshot.ownerId,
    firstName: snapshot.firstName,
    sites: snapshot.sites.map((s) => ({ id: s.id, label: s.label, ...(s.plan && { plan: s.plan }) })),
    savedAt: now(),
  };
  await run(name, "readwrite", (store) => store.put(stored));
}

/**
 * Gespeicherte Daten oder `null`. Ist die Baustellenliste älter als 14 Tage, wird sie gelöscht
 * und leer zurückgegeben (`stale: true`); Person und Vorname bleiben bis zum Abmelden.
 * `planCurrent`: Der Stand ist von heute (deutsche Zeit), „heute eingeplant“ stimmt also noch.
 */
export async function readOfflineSnapshot({
  name = OFFLINE_DB_NAME,
  now = Date.now,
}: {
  name?: string;
  now?: () => number;
} = {}): Promise<(OfflineSnapshot & { stale: boolean; planCurrent: boolean }) | null> {
  const stored = await run<StoredSnapshot>(name, "readonly", (store) => store.get(KEY));
  if (!stored) return null;
  const { key: _, ...snapshot } = stored;
  const stale = now() - snapshot.savedAt > OFFLINE_SITES_MAX_AGE_MS;
  if (stale && snapshot.sites.length > 0) {
    await run(name, "readwrite", (store) => store.put({ ...stored, sites: [] }));
  }
  const planCurrent = berlinDay(new Date(snapshot.savedAt)) === berlinDay(new Date(now()));
  return { ...snapshot, sites: stale ? [] : snapshot.sites, stale, planCurrent };
}

/** Beim Abmelden: alles löschen. */
export async function clearOfflineSnapshot({
  name = OFFLINE_DB_NAME,
}: {
  name?: string;
} = {}): Promise<void> {
  await run(name, "readwrite", (store) => store.clear());
}

/**
 * Ist eine andere Person angemeldet, gehören die Daten nicht mehr zu ihr: löschen, damit auf
 * weitergegebenen Handys weder Vorname noch Baustellenliste der vorigen Person angezeigt werden.
 */
export async function dropOfflineSnapshotOfOthers(
  ownerId: string,
  { name = OFFLINE_DB_NAME }: { name?: string } = {},
): Promise<boolean> {
  // Lesen und Löschen in einer Transaktion: Speichert die neue Person gleichzeitig ihre Daten,
  // werden diese nicht versehentlich mitgelöscht.
  let dropped = false;
  await run(name, "readwrite", (store) => {
    const get = store.get(KEY);
    get.onsuccess = () => {
      const stored = get.result as StoredSnapshot | undefined;
      if (stored && stored.ownerId !== ownerId) {
        store.delete(KEY);
        dropped = true;
      }
    };
    return undefined;
  });
  return dropped;
}
