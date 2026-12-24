import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backoffMs,
  bannerCountFor,
  bannerPendingCount,
  clearOutbox,
  createOutboxDb,
  discardFailed,
  discardUpload,
  enqueueUpload,
  fetchOutboxOwner,
  type OutboxDb,
  outboxCounts,
  ownPendingCount,
  processOutbox,
  uploadState,
} from "./outbox";
import {
  IDEMPOTENCY_HEADER,
  OUTBOX_CHANGED,
  OUTBOX_OWNER_HEADER,
  OUTBOX_OWNER_URL,
  REPORT_UPLOAD_URL,
} from "./protocol";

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
      expect(await processOutbox({ db, fetchImpl: respond(400), now, ownerId: owner })).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 1 });
    expect(events).toEqual([OUTBOX_CHANGED]);
  });

  it("sendet Uploads ohne Datei nur mit Feldern (z. B. Meldung ohne Foto)", async () => {
    await enqueueUpload({ ownerId: owner, url: "/api/test/meldungen", fields: { text: "Farbe fehlt" } }, db);
    const fetchImpl = respond(201);
    expect(await processOutbox({ db, fetchImpl, now, ownerId: owner })).toBe(1);
    const body = fetchImpl.mock.calls[0]?.[1]?.body as FormData;
    expect(body.get("text")).toBe("Farbe fehlt");
    expect(body.get("file")).toBeNull();
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it("sendet Foto + Felder mit Idempotency-Key und Besitzer, löscht nach Erfolg", async () => {
    const id = await enqueue();
    const fetchImpl = respond(201);
    expect(await processOutbox({ db, fetchImpl, now, ownerId: owner })).toBe(1);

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
    await processOutbox({ db, fetchImpl: respond(new TypeError("offline")), now, ownerId: owner });
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 0 });

    // Vor Ablauf der Wartezeit kein neuer Versuch.
    const early = respond(201);
    await processOutbox({ db, fetchImpl: early, now, ownerId: owner });
    expect(early).not.toHaveBeenCalled();

    clock += backoffMs(0);
    expect(await processOutbox({ db, fetchImpl: respond(201), now, ownerId: owner })).toBe(1);
  });

  it.each([500, 503])("Status %i: später erneut versuchen", async (status) => {
    const id = await enqueue();
    await processOutbox({ db, fetchImpl: respond(status), now, ownerId: owner });
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 0 });
    expect(await db.entries.get(id)).toMatchObject({ attempts: 1 });
  });

  it("429 (Kontingent): pausiert den Durchlauf, wartet und geht nach der Wartezeit durch", async () => {
    await enqueue();
    await enqueue();
    const limited = respond(429);
    expect(await processOutbox({ db, fetchImpl: limited, now, ownerId: owner })).toBe(0);
    // Nur ein Versuch: die übrigen Einträge werden in diesem Durchlauf nicht gesendet.
    expect(limited).toHaveBeenCalledTimes(1);
    expect(await outboxCounts(db)).toEqual({ pending: 2, failed: 0 });
    clock += backoffMs(0);
    expect(await processOutbox({ db, fetchImpl: respond(201, 201), now, ownerId: owner })).toBe(2);
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it("401 pausiert das Senden, ohne den Eintrag zu verändern", async () => {
    await enqueue();
    await enqueue();
    const fetchImpl = respond(401);
    expect(await processOutbox({ db, fetchImpl, now, ownerId: owner })).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await outboxCounts(db)).toEqual({ pending: 2, failed: 0 });
  });

  it("dauerhafte Fehler werden markiert und können verworfen werden", async () => {
    await enqueue();
    await processOutbox({ db, fetchImpl: respond(413), now, ownerId: owner });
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

  it("Personenwechsel: fremde Einträge werden übersprungen und nach Rückkehr gesendet", async () => {
    const other = "00000000-0000-4000-8000-000000000105";
    const firstId = await enqueue();
    await enqueueUpload({ ownerId: other, url: "/api/test/meldungen", fields: { text: "Leiter" } }, db);
    expect(await ownPendingCount(owner, db)).toBe(1);
    expect(await ownPendingCount(other, db)).toBe(1);

    // Sitzung abgelaufen, jemand anderes meldet sich an: nur dessen Eintrag wird gesendet.
    const asOther = respond(201);
    expect(await processOutbox({ db, fetchImpl: asOther, now, ownerId: other })).toBe(1);
    expect(asOther).toHaveBeenCalledTimes(1);
    expect(asOther.mock.calls[0]?.[0]).toBe("/api/test/meldungen");
    expect(await ownPendingCount(other, db)).toBe(0);

    // Der fremde Eintrag bleibt unverändert (keine Wartezeit, kein Fehler).
    expect(await db.entries.get(firstId)).toMatchObject({ status: "pending", attempts: 0, nextAttemptAt: 0 });

    // Die ursprüngliche Person ist zurück: sofort weiter senden.
    const asOwner = respond(201);
    expect(await processOutbox({ db, fetchImpl: asOwner, now, ownerId: owner })).toBe(1);
    expect(asOwner.mock.calls[0]?.[0]).toBe("/api/test/fotos");
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it("fremde Einträge älter als 30 Tage werden als fehlgeschlagen markiert (nicht gesendet, nicht gelöscht)", async () => {
    const other = "00000000-0000-4000-8000-000000000105";
    const oldId = await enqueue();
    await db.entries.update(oldId, { createdAt: clock });
    clock += 30 * 24 * 60 * 60_000; // genau 30 Tage: noch nicht verwaist
    const youngId = await enqueue();
    await db.entries.update(youngId, { createdAt: clock });
    const asOther = respond();
    await processOutbox({ db, fetchImpl: asOther, now, ownerId: other });
    expect(await db.entries.get(oldId)).toMatchObject({ status: "pending" });

    clock += 1;
    await processOutbox({ db, fetchImpl: asOther, now, ownerId: other });
    expect(asOther).not.toHaveBeenCalled();
    expect(await db.entries.get(oldId)).toMatchObject({ status: "failed", attempts: 0 });
    expect(await db.entries.get(youngId)).toMatchObject({ status: "pending", attempts: 0 });
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 1 });

    // In „Dieses Handy“ verwerfbar; der jüngere fremde Eintrag bleibt.
    await discardFailed(db);
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 0 });
  });

  it("fremde Einträge werden bei wiederholten Durchläufen und Zählungen nur einmal gelesen", async () => {
    const other = "00000000-0000-4000-8000-000000000105";
    const foreignId = await enqueue();
    const get = vi.spyOn(db.entries, "get");
    const readsOfForeign = () => get.mock.calls.filter(([key]) => Object.is(key, foreignId)).length;

    for (let i = 0; i < 3; i++) {
      await processOutbox({ db, fetchImpl: respond(), now, ownerId: other });
      expect(await ownPendingCount(other, db)).toBe(0);
    }
    expect(readsOfForeign()).toBe(1);
    expect(await ownPendingCount(owner, db)).toBe(1);
    expect(readsOfForeign()).toBe(1);

    // Gesendeter Eintrag zählt nicht mehr.
    await processOutbox({ db, fetchImpl: respond(201), now, ownerId: owner });
    expect(await ownPendingCount(owner, db)).toBe(0);
  });

  it("Banner: eigene wartende Einträge; Person unbekannt alle; abgemeldet keine", async () => {
    const other = "00000000-0000-4000-8000-000000000105";
    await enqueue();
    await enqueueUpload({ ownerId: other, url: "/api/test/meldungen", fields: { text: "Leiter" } }, db);
    expect(await bannerPendingCount(owner, db)).toBe(1);
    expect(await bannerPendingCount(undefined, db)).toBe(2);
    expect(await bannerPendingCount(null, db)).toBe(0);
  });

  it("Banner: zählt Meldungen getrennt von einzelnen Fotos, nur eigene", async () => {
    const other = "00000000-0000-4000-8000-000000000105";
    const report = (ownerId: string) =>
      enqueueUpload({ ownerId, url: REPORT_UPLOAD_URL, fields: { text: "Leiter" } }, db);
    await enqueue();
    await report(owner);
    await report(other);
    expect(await bannerCountFor(REPORT_UPLOAD_URL, owner, db)).toBe(1);
    expect(await bannerCountFor(REPORT_UPLOAD_URL, undefined, db)).toBe(2);
    expect(await bannerCountFor(REPORT_UPLOAD_URL, null, db)).toBe(0);
    // Nach dem Senden zählt nichts mehr.
    await processOutbox({ db, fetchImpl: respond(201, 201), now, ownerId: owner });
    expect(await bannerCountFor(REPORT_UPLOAD_URL, owner, db)).toBe(0);
  });

  it("uploadState und discardUpload: wartend, abgelehnt, bestätigt", async () => {
    const [rejected, sent, waiting] = [await enqueue(), await enqueue(), await enqueue()];
    await processOutbox({ db, fetchImpl: respond(400, 201, 500), now, ownerId: owner });
    const states = () => Promise.all([rejected, sent, waiting].map((id) => uploadState(id, db)));
    expect((await states()).sort()).toEqual(["failed", "pending", "sent"]);
    // Verworfen wird nur Abgelehntes, nie ein wartender Eintrag.
    for (const id of [rejected, sent, waiting]) await discardUpload(id, db);
    expect((await states()).sort()).toEqual(["pending", "sent", "sent"]);
  });

  it("ownPendingCount: nach clearOutbox und Neuanlage stimmt die Zählung", async () => {
    await enqueue();
    expect(await ownPendingCount(owner, db)).toBe(1);
    await clearOutbox(db);
    expect(await ownPendingCount(owner, db)).toBe(0);
    await enqueue();
    await enqueue();
    expect(await ownPendingCount(owner, db)).toBe(2);
  });

  it("409 (Anmeldung hat gewechselt) pausiert das Senden, ohne Wartezeit", async () => {
    const id = await enqueue();
    await enqueue();
    const fetchImpl = respond(409);
    expect(await processOutbox({ db, fetchImpl, now, ownerId: owner })).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await db.entries.get(id)).toMatchObject({ status: "pending", attempts: 0, nextAttemptAt: 0 });
  });

  it("fetchOutboxOwner: angemeldete Person, abgemeldet oder unbekannt", async () => {
    const ok = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ownerId: owner }));
    expect(await fetchOutboxOwner(ok)).toBe(owner);
    expect(ok.mock.calls[0]?.[0]).toBe(OUTBOX_OWNER_URL);
    expect(await fetchOutboxOwner(respond(401))).toBeNull();
    expect(await fetchOutboxOwner(respond(new TypeError("offline")))).toBeUndefined();
    expect(await fetchOutboxOwner(respond(503))).toBeUndefined();
  });

  it("clearOutbox löscht alles (Abmelden)", async () => {
    await enqueue();
    await clearOutbox(db);
    expect(await outboxCounts(db)).toEqual({ pending: 0, failed: 0 });
  });
});
