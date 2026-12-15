import { Dexie, type EntityTable } from "dexie";
import { IDEMPOTENCY_HEADER, OUTBOX_CHANGED, OUTBOX_OWNER_HEADER } from "./protocol";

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

/** Vorübergehende Fehler: später erneut versuchen. 409 = Foto gehört zu einer anderen Anmeldung. */
const RETRY_STATUS = new Set([408, 409, 425, 429]);

/** Fällige Uploads nacheinander senden. Gibt die Zahl erfolgreicher Uploads zurück. */
export async function processOutbox({
  db = outboxDb(),
  fetchImpl = fetch,
  now = Date.now,
}: {
  db?: OutboxDb;
  fetchImpl?: typeof fetch;
  now?: () => number;
} = {}): Promise<number> {
  // Nur IDs laden; Fotos einzeln lesen, damit nie mehrere gleichzeitig im Speicher liegen.
  const dueIds = await db.entries
    .where("[status+nextAttemptAt]")
    .between(["pending", Dexie.minKey], ["pending", now()], true, true)
    .primaryKeys();
  let uploaded = 0;
  let failed = 0;
  for (const id of dueIds) {
    const entry = await db.entries.get(id);
    if (!entry) continue;
    const status = await send(entry, fetchImpl);
    if (status !== undefined && status >= 200 && status < 300) {
      await db.entries.delete(id);
      uploaded++;
    } else if (status === 401) {
      break; // Nicht angemeldet: nach der Anmeldung geht es weiter.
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

/** Fehlgeschlagene Uploads verwerfen (Nutzer entscheidet in der Geräte-Ansicht). */
export async function discardFailed(db = outboxDb()): Promise<void> {
  await db.entries.where("status").equals("failed").delete();
  notify();
}

/** Alles löschen, z. B. beim Abmelden (Fotos sollen nicht auf geteilten Handys bleiben). */
export async function clearOutbox(db = outboxDb()): Promise<void> {
  await db.entries.clear();
  notify();
}
