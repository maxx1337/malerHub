import { randomUUID } from "node:crypto";
import { announcementFileDeletions, announcementRequests, announcements } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "@/server/storage/types";
import { berlinDay } from "./domain";
import { deleteFiles } from "./files";
import { runAnnouncementsTick } from "./jobs";
import { withStoredPhoto } from "./photos";
import {
  announcementPhotoKey,
  createAnnouncement,
  createAnnouncementWithPhoto,
  deleteAnnouncement,
  getAnnouncement,
  listAnnouncements,
  type PhotoUpload,
  updateAnnouncement,
} from "./service";

const A = SEED.tenants.a.id;
const HOUR = 60 * 60 * 1000;
const images = { photo: new Uint8Array([1, 2, 3]), thumb: new Uint8Array([4]) };
let t: TestDatabase;
let clock: number;
let storage: ReturnType<typeof createMemoryStorage>;
const ctx = (key: SeedUserKey) => seedContext(key);
const input = (extra: Record<string, unknown> = {}) => ({
  title: "Treffpunkt",
  body: "Text",
  pinned: false,
  expiresOn: null,
  photoAlt: "Lageplan mit Tor 2",
  ...extra,
});

/** Wie der Upload-Endpunkt: Dateien ablegen, dann speichern. */
const publish = (key = randomUUID(), extra = {}, who: SeedUserKey = "aOffice") =>
  withStoredPhoto({ db: t.app, storage }, ctx(who), images, (photo) =>
    createAnnouncementWithPhoto(t.app, ctx(who), input(extra), { idempotencyKey: key, photo }),
  );
const replace = (id: string, revision: number, key = randomUUID(), extra = {}) =>
  withStoredPhoto({ db: t.app, storage }, ctx("aOffice"), images, (photo) =>
    updateAnnouncement(t.app, ctx("aOffice"), id, input(extra), {
      revision,
      photo: { action: "replace", idempotencyKey: key, photo },
    }),
  );
const rows = () => t.owner.select().from(announcements);
async function onlyRow() {
  const [row, ...more] = await rows();
  if (!row || more.length > 0) throw new Error("genau ein Aushang erwartet");
  return row;
}
const files = () => [...storage.files.keys()].sort();
const filesOf = (row: { photoKey: string | null; thumbKey: string | null }) =>
  [row.photoKey, row.thumbKey].map(String).sort();
const tick = (extra = {}) =>
  runAnnouncementsTick({ jobs: t.jobs, storage, push: null, now: () => new Date(clock), ...extra });

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  clock = Date.now();
  storage = createMemoryStorage(() => new Date(clock));
  await t.owner.delete(announcements);
  await t.owner.delete(announcementRequests);
  await t.owner.delete(announcementFileDeletions);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Neuer Aushang mit Bild", () => {
  it("speichert Text und Bild zusammen, alle im Betrieb sehen es, andere Betriebe nicht", async () => {
    expect(await publish()).toEqual({ ok: true, data: { stored: true } });
    const row = await onlyRow();
    expect(row).toMatchObject({ photoAlt: "Lageplan mit Tor 2", photoByteSize: 3 });
    expect(files()).toEqual(filesOf(row));
    expect(row.photoKey).toMatch(new RegExp(`^announcements/${A}/`));
    const photoId = String(row.photoId);
    const [seen] = await listAnnouncements(t.app, ctx("aWorker1"));
    expect(seen?.photo).toEqual({ id: photoId, alt: "Lageplan mit Tor 2" });
    expect(await announcementPhotoKey(t.app, ctx("aWorker1"), photoId, "photo")).toBe(row.photoKey);
    expect(await announcementPhotoKey(t.app, ctx("aWorker1"), photoId, "thumb")).toBe(row.thumbKey);
    expect(await announcementPhotoKey(t.app, ctx("bWorker1"), photoId, "photo")).toBeNull();
  });

  it("Beschreibung ist Pflicht; nach Ablehnung bleibt keine Datei", async () => {
    expect(await publish(randomUUID(), { photoAlt: "  " })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await publish(randomUUID(), { photoAlt: "x".repeat(301) })).toMatchObject({ ok: false });
    expect(await publish(randomUUID(), { expiresOn: "2020-01-01" })).toMatchObject({ ok: false });
    expect([await rows(), files()]).toEqual([[], []]);
  });

  it("gleicher Upload zählt einmal: nacheinander, gleichzeitig und nach dem Löschen", async () => {
    const key = randomUUID();
    const results = await Promise.all([publish(key), publish(key)]);
    expect(results.filter((r) => r.ok && r.data.stored)).toHaveLength(1);
    expect(await publish(key)).toEqual({ ok: true, data: { stored: false } });
    const row = await onlyRow();
    expect(files()).toEqual(filesOf(row));
    await deleteAnnouncement(t.app, ctx("aOffice"), row.id);
    expect(await publish(key)).toEqual({ ok: true, data: { stored: false } });
    expect(await rows()).toEqual([]);
    // Der Schlüssel gilt je Betrieb.
    expect(await publish(key, {}, "bOffice")).toEqual({ ok: true, data: { stored: true } });
  });

  it("Fehler beim Speichern: Dateien weg; Commit doch gelungen: Dateien bleiben", async () => {
    const fail = (before: (photo: PhotoUpload["photo"]) => Promise<unknown>) =>
      withStoredPhoto({ db: t.app, storage }, ctx("aOffice"), images, async (photo) => {
        await before(photo);
        throw new Error("Verbindung weg");
      });
    await expect(fail(async () => {})).rejects.toThrow("Verbindung weg");
    expect(files()).toEqual([]);

    const put = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementation(async (key, data, type) => {
      if (key.endsWith("vorschau.jpg")) throw new Error("Speicher voll");
      await put(key, data, type);
    });
    await expect(publish()).rejects.toThrow("Speicher voll");
    expect([await rows(), files()]).toEqual([[], []]);
    vi.mocked(storage.put).mockRestore();

    await expect(
      fail((photo) =>
        createAnnouncementWithPhoto(t.app, ctx("aOffice"), input(), { idempotencyKey: randomUUID(), photo }),
      ),
    ).rejects.toThrow("Verbindung weg");
    expect(files()).toEqual(filesOf(await onlyRow()));
  });
});

describe("Bearbeiten", () => {
  it("Textänderung behält das Bild, setzt „neu“ und Push nicht zurück", async () => {
    await publish();
    await tick();
    const before = await onlyRow();
    expect(before.notifiedAt).not.toBeNull();
    const change = { revision: 0, photo: { action: "keep" } } as const;
    const result = await updateAnnouncement(t.app, ctx("aOffice"), before.id, input({ body: "Neu" }), change);
    expect(result).toEqual({ ok: true, data: { stored: true, removedFiles: [] } });
    const { photoId, photoKey, notifiedAt, createdAt } = before;
    expect(await onlyRow()).toMatchObject({
      body: "Neu",
      revision: 1,
      photoId,
      photoKey,
      notifiedAt,
      createdAt,
    });
    expect(files()).toEqual(filesOf(before));
  });

  it("ergänzen, ersetzen, entfernen: neue ID je Bild, alte Dateien gelöscht, kein neuer Push", async () => {
    const created = await createAnnouncement(t.app, ctx("aOffice"), input());
    if (!created.ok) throw new Error(created.message);
    const id = created.data.id;
    expect((await getAnnouncement(t.app, ctx("aOffice"), id))?.photo).toBeNull();
    await tick();

    expect(await replace(id, 0)).toMatchObject({ ok: true, data: { stored: true, removedFiles: [] } });
    const first = await onlyRow();
    const replaced = await replace(id, 1, randomUUID(), { photoAlt: "Neues Regal" });
    const second = await onlyRow();
    if (!replaced.ok) throw new Error(replaced.message);
    expect(replaced.data.removedFiles.sort()).toEqual(filesOf(first));
    await deleteFiles(storage, replaced.data.removedFiles);
    expect(files()).toEqual(filesOf(second));
    expect(second.photoAlt).toBe("Neues Regal");
    // Der alte Link liefert nie das neue Bild.
    expect(await announcementPhotoKey(t.app, ctx("aOffice"), String(first.photoId), "photo")).toBeNull();

    const removed = await updateAnnouncement(t.app, ctx("aOffice"), id, input({ photoAlt: "" }), {
      revision: 2,
      photo: { action: "remove" },
    });
    expect(removed).toMatchObject({ ok: true });
    expect(await onlyRow()).toMatchObject({ photoId: null, photoAlt: null, photoByteSize: null });
    expect((await tick()).notified).toBe(0);
    expect(files()).toEqual([]);
  });

  it("überschreibt keine neuere Änderung; Wiederholung stellt ein ersetztes Bild nicht wieder her", async () => {
    await publish();
    const start = await onlyRow();
    const key = randomUUID();
    expect(await replace(start.id, 0, key)).toMatchObject({ ok: true, data: { stored: true } });
    const mine = await onlyRow();
    // Andere Person mit altem Stand: nichts geändert, Datei wieder weg.
    expect(await replace(start.id, 0)).toMatchObject({ ok: false, reason: "conflict" });
    const keep = { revision: 0, photo: { action: "keep" } } as const;
    expect(await updateAnnouncement(t.app, ctx("aAdmin"), start.id, input(), keep)).toMatchObject({
      reason: "conflict",
    });
    expect(await onlyRow()).toEqual(mine);
    expect(await replace(start.id, 1)).toMatchObject({ ok: true });
    const newest = await onlyRow();
    expect(await replace(start.id, 0, key)).toMatchObject({ ok: true, data: { stored: false } });
    expect(await onlyRow()).toEqual(newest);
    // Zwei Bearbeitungen gleichzeitig: genau eine gewinnt.
    const both = await Promise.all([replace(start.id, 2), replace(start.id, 2)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    await tick();
    expect(files()).toEqual(filesOf(await onlyRow()));
  });

  it("fremder Betrieb kann nichts ändern", async () => {
    await publish();
    const row = await onlyRow();
    for (const action of ["keep", "remove"] as const)
      expect(
        await updateAnnouncement(t.app, ctx("bOffice"), row.id, input(), { revision: 0, photo: { action } }),
      ).toMatchObject({ reason: "gone" });
    expect(await deleteAnnouncement(t.app, ctx("bOffice"), row.id)).toMatchObject({ reason: "gone" });
    expect(await onlyRow()).toEqual(row);
  });
});

describe("Ablauf und Löschen", () => {
  it("Bild gilt bis einschließlich „gilt bis“, ab 0 Uhr in Berlin nicht mehr (auch vor dem Job)", async () => {
    await publish();
    await t.owner.update(announcements).set({ expiresOn: "2026-12-17", pinned: true });
    const photoId = String((await onlyRow()).photoId);
    const at = (time: string) =>
      announcementPhotoKey(t.app, ctx("aWorker1"), photoId, "photo", new Date(time));
    expect(await at("2026-12-17T22:59:59Z")).not.toBeNull();
    expect(await at("2026-12-17T23:00:00Z")).toBeNull();
  });

  it("Job löscht abgelaufene samt Dateien (auch angeheftet und ohne Modul), gültige und undatierte bleiben", async () => {
    await publish();
    await t.owner.update(announcements).set({ expiresOn: "2020-01-01", pinned: true });
    await publish(randomUUID(), { expiresOn: berlinDay() });
    await publish();
    const left = (await rows()).filter((r) => r.expiresOn !== "2020-01-01");
    const summary = await tick({ jobs: { ...t.jobs, activeTenants: async () => [] } });
    expect(summary).toMatchObject({ deleted: 1, filesDeleted: 2, notified: 0 });
    expect(files()).toEqual(left.flatMap(filesOf).sort());
    expect(await tick()).toMatchObject({ deleted: 0, filesDeleted: 0 });
  });

  it("fehlgeschlagene Löschung einer Datei wird nachgeholt, auch nach einem Neustart", async () => {
    await publish();
    const row = await onlyRow();
    const result = await deleteAnnouncement(t.app, ctx("aOffice"), row.id);
    if (!result.ok) throw new Error(result.message);
    const remove = storage.delete.bind(storage);
    vi.spyOn(storage, "delete").mockImplementation(async (key) => {
      if (key === row.thumbKey) throw new Error("Speicher weg");
      await remove(key);
    });
    await deleteFiles(storage, result.data.removedFiles);
    await tick();
    expect(files()).toEqual([row.thumbKey]);
    expect(await t.owner.select().from(announcementFileDeletions)).toMatchObject([
      { storageKey: row.thumbKey, tenantId: A },
    ]);
    vi.mocked(storage.delete).mockRestore();
    await tick();
    expect([files(), await t.owner.select().from(announcementFileDeletions)]).toEqual([[], []]);
  });

  it("verwaiste Dateien erst nach einer Stunde, nur im eigenen Bereich", async () => {
    await publish();
    const used = files();
    const orphan = `announcements/${A}/${randomUUID()}/bild.jpg`;
    const foreign = [`reports/${A}/x.jpg`, `announcements/${randomUUID()}/x/bild.jpg`];
    for (const key of [orphan, ...foreign]) await storage.put(key, images.photo, "image/jpeg");
    clock += HOUR - 1;
    await tick();
    expect(files()).toContain(orphan);
    clock += 1;
    await tick();
    expect(files()).toEqual([...used, ...foreign].sort());
  });

  it("scheitert das Benachrichtigen, wird trotzdem gelöscht", async () => {
    await publish();
    await t.owner.update(announcements).set({ expiresOn: "2020-01-01" });
    let first = true;
    const jobs: typeof t.jobs = {
      ...t.jobs,
      withTenant: (tenantId, fn) => {
        if (tenantId === A && first) {
          first = false;
          return Promise.reject(new Error("Benachrichtigen kaputt"));
        }
        return t.jobs.withTenant(tenantId, fn);
      },
    };
    await expect(tick({ jobs })).rejects.toThrow("1 Betrieb");
    expect([await rows(), files()]).toEqual([[], []]);
  });
});
