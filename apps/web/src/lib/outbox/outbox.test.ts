import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backoffMs,
  clearOutbox,
  createOutboxDb,
  discardFailed,
  enqueueUpload,
  type OutboxDb,
  outboxCounts,
  processOutbox,
} from "./outbox";
import { IDEMPOTENCY_HEADER, OUTBOX_CHANGED, OUTBOX_OWNER_HEADER } from "./protocol";

let db: OutboxDb;
let clock: number;
const now = () => clock;
const owner = "00000000-0000-4000-8000-000000000104";

const photo = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
const enqueue = () =>
  enqueueUpload(
    { ownerId: owner, url: "/api/test/fotos", file: photo(), fileName: "foto.jpg", fields: { a: "1" } },
    db,
  );
const respond = (...statuses: (number | Error)[]) => {
  const fn = vi.fn<typeof fetch>();
  for (const s of statuses) {
    if (s instanceof Error) fn.mockRejectedValueOnce(s);
    else fn.mockResolvedValueOnce(new Response(null, { status: s }));
  }
  return fn;
};

beforeEach(() => {
  clock = Date.now();
  db = createOutboxDb(`test-${crypto.randomUUID()}`);
});
afterEach(async () => {
  await db.delete();
});

describe("Outbox", () => {
  it("meldet auch endgültig fehlgeschlagene Uploads (Anzeigen aktualisieren)", async () => {
    await enqueue();
    const events: string[] = [];
    const dispatch = vi.fn((e: Event) => events.push(e.type));
    vi.stubGlobal("dispatchEvent", dispatch);
    try {
      expect(await processOutbox({ db, fetchImpl: respond(400), now })).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 1 });
    expect(events).toEqual([OUTBOX_CHANGED]);
  });

  it("sendet Uploads ohne Datei nur mit Feldern (z. B. Meldung ohne Foto)", async () => {
    await enqueueUpload({ ownerId: owner, url: "/api/test/meldungen", fields: { text: "Farbe fehlt" } }, db);
    const fetchImpl = respond(201);
    expect(await processOutbox({ db, fetchImpl, now })).toBe(1);
    const body = fetchImpl.mock.calls[0]?.[1]?.body as FormData;
    expect(body.get("text")).toBe("Farbe fehlt");
    expect(body.get("file")).toBeNull();
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it("sendet Foto + Felder mit Idempotency-Key und Besitzer, löscht nach Erfolg", async () => {
    const id = await enqueue();
    const fetchImpl = respond(201);
    expect(await processOutbox({ db, fetchImpl, now })).toBe(1);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/test/fotos");
    const headers = init?.headers as Record<string, string>;
    expect(headers[IDEMPOTENCY_HEADER]).toBe(id);
    expect(headers[OUTBOX_OWNER_HEADER]).toBe(owner);
    const body = init?.body as FormData;
    expect(body.get("a")).toBe("1");
    const file = body.get("file") as File;
    expect(file.name).toBe("foto.jpg");
    expect(file.type).toBe("image/jpeg");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it("ohne Netz bleibt der Upload liegen und wird nach Wartezeit wiederholt", async () => {
    await enqueue();
    await processOutbox({ db, fetchImpl: respond(new TypeError("offline")), now });
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 0 });

    // Vor Ablauf der Wartezeit kein neuer Versuch.
    const early = respond(201);
    await processOutbox({ db, fetchImpl: early, now });
    expect(early).not.toHaveBeenCalled();

    clock += backoffMs(0);
    expect(await processOutbox({ db, fetchImpl: respond(201), now })).toBe(1);
  });

  it.each([500, 503, 409, 429])("Status %i: später erneut versuchen", async (status) => {
    await enqueue();
    await processOutbox({ db, fetchImpl: respond(status), now });
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 0 });
  });

  it("401 pausiert das Senden, ohne den Eintrag zu verändern", async () => {
    await enqueue();
    await enqueue();
    const fetchImpl = respond(401);
    expect(await processOutbox({ db, fetchImpl, now })).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await outboxCounts(db)).toEqual({ pending: 2, failed: 0 });
  });

  it("dauerhafte Fehler werden markiert und können verworfen werden", async () => {
    await enqueue();
    await processOutbox({ db, fetchImpl: respond(413), now });
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 1 });
    await discardFailed(db);
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it("nimmt nur Ziele innerhalb der App an", async () => {
    await expect(
      enqueueUpload({ ownerId: owner, url: "https://example.test/x", file: photo(), fileName: "f.jpg" }, db),
    ).rejects.toThrow();
  });

  it("Wartezeit wächst und ist begrenzt", () => {
    expect(backoffMs(0)).toBe(5_000);
    expect(backoffMs(1)).toBe(10_000);
    expect(backoffMs(20)).toBe(15 * 60_000);
  });

  it("clearOutbox löscht alles (Abmelden)", async () => {
    await enqueue();
    await clearOutbox(db);
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });
});
