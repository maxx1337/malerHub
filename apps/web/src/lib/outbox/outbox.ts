import { Dexie, type EntityTable } from "dexie";
import { IDEMPOTENCY_HEADER, OUTBOX_CHANGED, OUTBOX_OWNER_HEADER, OUTBOX_OWNER_URL } from "./protocol";

/**
 * Outbox für Uploads (Fotos) auf dem Handy. Ein Upload wird zuerst in IndexedDB gespeichert
 * und dann gesendet; ohne Netz bleibt er liegen und wird später automatisch wiederholt.
 * Gespeichert wird nur bis zum erfolgreichen Upload (danach sofort gelöscht).
 */
export interface OutboxEntry {
  /** UUID, zugleich Idempotency-Key. */
  id: string;
  ownerId: string;
  /** Ziel in der App, z. B. `/api/fuehrerschein/fotos`. */
  url: string;
  fields: Record<string, string>;
  /**
   * ArrayBuffer statt Blob: zuverlässiger in IndexedDB (ältere Safari-Versionen).
   * Fehlt bei Uploads ohne Foto (z. B. Meldung nur mit Text).
   */
  file?: { data: ArrayBuffer; type: string; name: string };
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  status: "pending" | "failed";
}

export type OutboxDb = Dexie & { entries: EntityTable<OutboxEntry, "id"> };

export function createOutboxDb(name = "malerhub-outbox"): OutboxDb {
  const db = new Dexie(name) as OutboxDb;
  db.version(1).stores({ entries: "id, status, [status+nextAttemptAt]" });
  return db;
}

let shared: OutboxDb | undefined;
export const outboxDb = () => (shared ??= createOutboxDb());

const notify = () => globalThis.dispatchEvent?.(new Event(OUTBOX_CHANGED));

export interface EnqueueInput {
  ownerId: string;
  url: string;
  /** Optional: ohne Datei werden nur die Felder gesendet. */
  file?: Blob;
  fileName?: string;
  fields?: Record<string, string>;
}

export async function enqueueUpload(input: EnqueueInput, db = outboxDb()): Promise<string> {
  if (!input.url.startsWith("/") || input.url.startsWith("//"))
    throw new Error("Nur Ziele innerhalb der App");
  const id = crypto.randomUUID();
  await db.entries.add({
    id,
    ownerId: input.ownerId,
    url: input.url,
    fields: input.fields ?? {},
    file: input.file
      ? { data: await input.file.arrayBuffer(), type: input.file.type, name: input.fileName ?? "datei" }
      : undefined,
    createdAt: Date.now(),
    attempts: 0,
    nextAttemptAt: 0,
    status: "pending",
  });
  // Browser bitten, die Daten nicht bei Speicherknappheit zu löschen.
  void globalThis.navigator?.storage?.persist?.().catch(() => {});
  notify();
  return id;
}

/** Wartezeit bis zum nächsten Versuch: 5 s, 10 s, 20 s … höchstens 15 min. */
export const backoffMs = (attempts: number) => Math.min(5_000 * 2 ** attempts, 15 * 60_000);

/** Vorübergehende Fehler: später erneut versuchen. */
const RETRY_STATUS = new Set([408, 425]);

/** Ab diesem Alter gilt ein wartender Eintrag einer anderen Person als verwaist. */
export const ORPHAN_AFTER_MS = 30 * 24 * 60 * 60_000;

/**
 * Besitzer, Alter und Ziel je Eintrag (ändern sich nie). So werden fremde Einträge samt Foto nur
 * einmal aus IndexedDB gelesen, nicht bei jedem Durchlauf und jeder Zählung erneut.
 * Nur im Speicher (Dexie-Schema bleibt unverändert, das Format auf den Geräten ist Vertrag).
 */
interface EntryMeta {
  ownerId: string;
  createdAt: number;
  url: string;
}
const metaCache = new WeakMap<OutboxDb, Map<string, EntryMeta>>();
function metaOf(db: OutboxDb): Map<string, EntryMeta> {
  let meta = metaCache.get(db);
  if (!meta) {
    meta = new Map();
    metaCache.set(db, meta);
  }
  return meta;
}

/** Eintrag lesen und Besitzer merken; `undefined`, wenn es ihn nicht mehr gibt. */
async function readEntry(db: OutboxDb, id: string): Promise<OutboxEntry | undefined> {
  const entry = await db.entries.get(id);
  if (entry) metaOf(db).set(id, { ownerId: entry.ownerId, createdAt: entry.createdAt, url: entry.url });
  else metaOf(db).delete(id);
  return entry;
}

/**
 * Fällige Uploads der angemeldeten Person (`ownerId`) nacheinander senden. Einträge anderer
 * Personen (z. B. nach abgelaufener Sitzung und Anmeldung einer Kollegin auf demselben Handy)
 * bleiben unverändert liegen und werden gesendet, sobald ihre Person wieder angemeldet ist.
 * Sind sie älter als 30 Tage, gelten sie als verwaist und werden als fehlgeschlagen markiert
 * (nicht gesendet, nicht gelöscht): Dann zeigt „Dieses Handy“ sie an und sie können verworfen werden.
 * Gibt die Zahl erfolgreicher Uploads zurück.
 */
export async function processOutbox({
  db = outboxDb(),
  fetchImpl = fetch,
  now = Date.now,
  ownerId,
}: {
  db?: OutboxDb;
  fetchImpl?: typeof fetch;
  now?: () => number;
  ownerId: string;
}): Promise<number> {
  // Nur IDs laden; Fotos einzeln lesen, damit nie mehrere gleichzeitig im Speicher liegen.
  const dueIds = await db.entries
    .where("[status+nextAttemptAt]")
    .between(["pending", Dexie.minKey], ["pending", now()], true, true)
    .primaryKeys();
  const meta = metaOf(db);
  let uploaded = 0;
  let failed = 0;
  for (const id of dueIds) {
    let loaded: OutboxEntry | undefined;
    let known = meta.get(id);
    if (!known) {
      loaded = await readEntry(db, id);
      if (!loaded) continue;
      known = { ownerId: loaded.ownerId, createdAt: loaded.createdAt, url: loaded.url };
    }
    if (known.ownerId !== ownerId) {
      // Fremder Eintrag: ohne erneutes Lesen überspringen, verwaist als fehlgeschlagen markieren.
      if (now() - known.createdAt > ORPHAN_AFTER_MS) {
        if (await db.entries.update(id, { status: "failed" })) failed++;
        meta.delete(id);
      }
      continue;
    }
    const entry = loaded ?? (await readEntry(db, id));
    if (!entry) continue;
    const status = await send(entry, fetchImpl);
    if (status !== undefined && status >= 200 && status < 300) {
      await db.entries.delete(id);
      meta.delete(id);
      uploaded++;
    } else if (status === 401 || status === 409) {
      // Nicht (mehr) bzw. anders angemeldet: Eintrag unverändert lassen, nach erneuter Abfrage geht es weiter.
      break;
    } else if (status === 429) {
      // Kontingent erreicht: diesen Eintrag später erneut versuchen und die übrigen in diesem Durchlauf
      // nicht senden (sie würden ebenfalls abgelehnt und zählen sonst Versuche hoch).
      await db.entries.update(id, {
        attempts: entry.attempts + 1,
        nextAttemptAt: now() + backoffMs(entry.attempts),
      });
      break;
    } else if (status === undefined || status >= 500 || RETRY_STATUS.has(status)) {
      await db.entries.update(id, {
        attempts: entry.attempts + 1,
        nextAttemptAt: now() + backoffMs(entry.attempts),
      });
    } else {
      // Dauerhafter Fehler (z. B. 400, 403, 413): nicht endlos wiederholen, in der Geräte-Ansicht zeigen.
      await db.entries.update(id, { status: "failed" });
      failed++;
    }
  }
  // Anzeigen aktualisieren (angekommen bzw. endgültig fehlgeschlagen).
  if (uploaded > 0 || failed > 0) notify();
  return uploaded;
}

/** HTTP-Status oder `undefined` bei Netzfehler. */
async function send(entry: OutboxEntry, fetchImpl: typeof fetch): Promise<number | undefined> {
  const body = new FormData();
  for (const [key, value] of Object.entries(entry.fields)) body.append(key, value);
  if (entry.file) {
    body.append("file", new Blob([entry.file.data], { type: entry.file.type }), entry.file.name);
  }
  try {
    const res = await fetchImpl(entry.url, {
      method: "POST",
      body,
      credentials: "same-origin",
      headers: { [IDEMPOTENCY_HEADER]: entry.id, [OUTBOX_OWNER_HEADER]: entry.ownerId },
    });
    return res.status;
  } catch {
    return undefined;
  }
}

export async function outboxCounts(db = outboxDb()): Promise<{ pending: number; failed: number }> {
  const [pending, failed] = await Promise.all([
    db.entries.where("status").equals("pending").count(),
    db.entries.where("status").equals("failed").count(),
  ]);
  return { pending, failed };
}

/**
 * Wartende Uploads einer Person (Hinweis-Banner zählt nur eigene Einträge). Lädt nur die IDs
 * und liest nur noch unbekannte Einträge einmal; der Rest wird aus dem Speicher gezählt.
 */
export async function ownPendingCount(ownerId: string, db = outboxDb()): Promise<number> {
  const ids = await db.entries.where("status").equals("pending").primaryKeys();
  const meta = metaOf(db);
  const waiting = new Set(ids);
  // Gesendete, verworfene oder fehlgeschlagene Einträge vergessen.
  for (const id of meta.keys()) if (!waiting.has(id)) meta.delete(id);
  let count = 0;
  for (const id of ids) {
    const owner = meta.get(id)?.ownerId ?? (await readEntry(db, id))?.ownerId;
    if (owner === ownerId) count++;
  }
  return count;
}

/**
 * Zahl im Hinweis-Banner: eigene wartende Einträge. Ist die Person noch unbekannt
 * (`undefined`, z. B. App ohne Netz geöffnet), alle wartenden; ohne Anmeldung (`null`) keine.
 */
export async function bannerPendingCount(owner: string | null | undefined, db = outboxDb()): Promise<number> {
  if (owner === null) return 0;
  if (owner === undefined) return db.entries.where("status").equals("pending").count();
  return ownPendingCount(owner, db);
}

/**
 * Wie viele der im Banner gezählten Einträge an `url` gehen (Meldungen, Aushänge). Gleiche
 * Regeln für die Person wie `bannerPendingCount`; Einträge werden höchstens einmal gelesen.
 */
export async function bannerCountFor(
  url: string,
  owner: string | null | undefined,
  db = outboxDb(),
): Promise<number> {
  if (owner === null) return 0;
  const ids = await db.entries.where("status").equals("pending").primaryKeys();
  let count = 0;
  for (const id of ids) {
    const entry = metaOf(db).get(id) ?? (await readEntry(db, id));
    if (entry?.url === url && (owner === undefined || entry.ownerId === owner)) count++;
  }
  return count;
}

/**
 * Angemeldete Person laut Server: ID, `null` ohne Anmeldung, `undefined` wenn unbekannt
 * (kein Netz, Serverfehler). Dann gilt das zuletzt bekannte Ergebnis weiter.
 */
export async function fetchOutboxOwner(fetchImpl: typeof fetch = fetch): Promise<string | null | undefined> {
  try {
    const res = await fetchImpl(OUTBOX_OWNER_URL, { credentials: "same-origin", cache: "no-store" });
    if (res.status === 401) return null;
    if (!res.ok) return undefined;
    const body: unknown = await res.json();
    const ownerId = typeof body === "object" && body !== null && "ownerId" in body ? body.ownerId : undefined;
    return typeof ownerId === "string" && ownerId !== "" ? ownerId : undefined;
  } catch {
    return undefined;
  }
}

/** Stand eines Eintrags; `sent`: gibt es nicht mehr, also vom Server bestätigt. */
export async function uploadState(id: string, db = outboxDb()): Promise<"pending" | "failed" | "sent"> {
  return (await db.entries.get(id))?.status ?? "sent";
}

/** Einen abgelehnten Eintrag entfernen, weil die Person ihn gerade korrigiert neu sendet. */
export async function discardUpload(id: string, db = outboxDb()): Promise<void> {
  await db.entries
    .where("id")
    .equals(id)
    .and((e) => e.status === "failed")
    .delete();
  notify();
}

/** Fehlgeschlagene Uploads verwerfen (Nutzer entscheidet in der Geräte-Ansicht). */
export async function discardFailed(db = outboxDb()): Promise<void> {
  await db.entries.where("status").equals("failed").delete();
  notify();
}

/** Alles löschen, z. B. beim Abmelden (Fotos sollen nicht auf dem Handy bleiben, z. B. vor Weitergabe eines Firmenhandys). */
export async function clearOutbox(db = outboxDb()): Promise<void> {
  await db.entries.clear();
  metaOf(db).clear();
  notify();
}
