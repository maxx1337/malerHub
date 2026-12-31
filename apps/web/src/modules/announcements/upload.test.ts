import { randomUUID } from "node:crypto";
import { announcementRequests, announcements } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as update } from "@/app/api/aushaenge/[id]/route";
import { GET as getPhoto } from "@/app/api/aushaenge/fotos/[id]/route";
import { GET as getThumb } from "@/app/api/aushaenge/fotos/[id]/vorschau/route";
import { POST as create } from "@/app/api/aushaenge/route";
import { IDEMPOTENCY_HEADER, OUTBOX_OWNER_HEADER } from "@/lib/outbox/protocol";
import { MAX_PHOTO_BYTES } from "@/lib/photo-normalize";
import { triggerAnnouncementsRun } from "@/server/jobs";
import { deriveUrlKey, signPath } from "@/server/storage/signed-url";
import { createMemoryStorage } from "@/server/storage/types";
import { photoPath } from "./domain";

const state = vi.hoisted(() => ({
  db: null as unknown,
  user: null as unknown,
  storage: null as unknown,
  modules: ["announcements"],
}));
const urlKey = deriveUrlKey("test");
vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: () => state.db }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => state.user }));
vi.mock("@/server/modules", () => ({ tenantModules: async () => state.modules }));
vi.mock("@/server/jobs", () => ({ triggerAnnouncementsRun: vi.fn(async () => {}) }));
vi.mock("@/server/live", () => ({ publishAfterResponse: vi.fn() }));
vi.mock("@/server/storage", () => ({ fileStorage: () => state.storage, signedUrlKey: () => urlKey }));

let t: TestDatabase;
let jpeg: Uint8Array;
let storage: ReturnType<typeof createMemoryStorage>;
const signIn = (key: SeedUserKey | null) => {
  state.user = key && { ctx: seedContext(key) };
};
const as = (key: SeedUserKey) => SEED.users[key].id;

function request(
  opts: { key?: string; owner?: string; file?: Uint8Array; fields?: Record<string, string> } = {},
) {
  const form = new FormData();
  const fields = { title: "Treffpunkt", body: "Text", expiresOn: "", photoAlt: "Lageplan", ...opts.fields };
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", new Blob([(opts.file ?? jpeg) as BlobPart], { type: "image/jpeg" }), "x.jpg");
  return new Request("http://localhost/api/aushaenge", {
    method: "POST",
    body: form,
    headers: {
      [IDEMPOTENCY_HEADER]: opts.key ?? randomUUID(),
      [OUTBOX_OWNER_HEADER]: opts.owner ?? as("aOffice"),
    },
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const rows = () => t.owner.select().from(announcements);
async function onlyRow() {
  const [row, ...more] = await rows();
  if (!row || more.length > 0) throw new Error("genau ein Aushang erwartet");
  return row;
}

beforeAll(async () => {
  t = await createTestDatabase();
  state.db = t.app;
  jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#4a7" } })
    .jpeg()
    .toBuffer();
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  storage = createMemoryStorage();
  state.storage = storage;
  state.modules = ["announcements"];
  signIn("aOffice");
  vi.mocked(triggerAnnouncementsRun).mockClear();
  await t.owner.delete(announcements);
  await t.owner.delete(announcementRequests);
});

describe("POST /api/aushaenge", () => {
  it("speichert und stößt den Push einmal an; Wiederholung nach verlorener Antwort ändert nichts", async () => {
    const key = randomUUID();
    expect((await create(request({ key }))).status).toBe(201);
    const again = await create(request({ key }));
    expect([again.status, await again.json()]).toEqual([200, { stored: false }]);
    // Auch wenn die Angaben inzwischen ungültig wären (Ablaufdatum vorbei).
    expect((await create(request({ key, fields: { expiresOn: "2020-01-01" } }))).status).toBe(200);
    expect(await rows()).toHaveLength(1);
    expect(storage.files.size).toBe(2);
    expect(triggerAnnouncementsRun).toHaveBeenCalledTimes(1);
  });

  it("weist ohne Anmeldung, Recht, Modul oder mit anderer Person ab, ohne etwas zu speichern", async () => {
    signIn(null);
    const signedOut = await create(request());
    expect([signedOut.status, signedOut.headers.get("location")]).toEqual([401, null]);
    signIn("aWorker1");
    expect((await create(request({ owner: as("aWorker1") }))).status).toBe(403);
    signIn("aOffice");
    expect((await create(request({ owner: as("aAdmin") }))).status).toBe(409);
    state.modules = [];
    expect((await create(request())).status).toBe(404);
    expect([await rows(), storage.files.size]).toEqual([[], 0]);
  });

  it("Dateigrenze einschließlich 10 MiB, beschädigte Dateien und fehlende Beschreibung", async () => {
    // Nullbytes hinter dem Bildende stören das Lesen nicht: genau an der Grenze.
    const padded = (size: number) => {
      const bytes = new Uint8Array(size);
      bytes.set(jpeg);
      return bytes;
    };
    expect((await create(request({ file: padded(MAX_PHOTO_BYTES) }))).status).toBe(201);
    expect((await create(request({ file: padded(MAX_PHOTO_BYTES + 1) }))).status).toBe(413);
    expect((await create(request({ file: jpeg.slice(0, 400) }))).status).toBe(415);
    const missing = await create(request({ fields: { photoAlt: " " } }));
    expect(missing.status).toBe(400);
    expect((await missing.json()).message).toMatch(/beschreiben/);
    expect(await rows()).toHaveLength(1);
    expect(storage.files.size).toBe(2);
  });
});

describe("POST /api/aushaenge/<id>", () => {
  it("ersetzt das Bild, löscht das alte sofort, kein Push; veralteter Stand ergibt 412", async () => {
    await create(request());
    vi.mocked(triggerAnnouncementsRun).mockClear();
    const before = await onlyRow();
    const send = (revision: string) => update(request({ fields: { revision } }), params(before.id));
    expect((await send("0")).status).toBe(201);
    const after = await onlyRow();
    expect(after.photoId).not.toBe(before.photoId);
    expect([...storage.files.keys()].sort()).toEqual([after.photoKey, after.thumbKey].sort());
    expect(triggerAnnouncementsRun).not.toHaveBeenCalled();
    expect(after.reannouncedAt).toBeNull();
    for (const stale of ["0", ""]) {
      const conflict = await send(stale);
      expect(conflict.status).toBe(412);
      expect((await conflict.json()).message).toMatch(/inzwischen geändert/);
    }
    expect((await update(request(), params(randomUUID()))).status).toBe(404);
    expect((await update(request(), params("x"))).status).toBe(404);
    expect(await onlyRow()).toEqual(after);
    expect(storage.files.size).toBe(2);
    // „Alle erneut benachrichtigen“ stößt den Job an.
    const again = request({ fields: { revision: "1", reannounce: "on" } });
    expect((await update(again, params(before.id))).status).toBe(201);
    expect((await onlyRow()).reannouncedAt).toBeInstanceOf(Date);
    expect(triggerAnnouncementsRun).toHaveBeenCalledOnce();
  });
});

describe("Auslieferung", () => {
  const get = (path: string, id: string) =>
    (path.includes("/vorschau") ? getThumb : getPhoto)(new Request(`http://localhost${path}`), params(id));
  const signed = (id: string, variant: "photo" | "thumb", now?: number) =>
    get(signPath(urlKey, photoPath(id, variant), now), id);

  it("nur angemeldet, mit gültiger Signatur für genau diese Variante, solange der Aushang gilt", async () => {
    await create(request());
    const row = await onlyRow();
    const id = String(row.photoId);
    signIn("aWorker1");
    const load = vi.spyOn(storage, "get");
    for (const variant of ["photo", "thumb"] as const) {
      const ok = await signed(id, variant);
      expect([ok.status, ok.headers.get("cache-control"), ok.headers.get("content-type")]).toEqual([
        200,
        "private, no-store, max-age=0",
        "image/jpeg",
      ]);
    }
    load.mockClear();
    const denied = async (response: Promise<Response>, status: number) => {
      const res = await response;
      expect([res.status, res.headers.get("cache-control")]).toEqual([
        status,
        "private, no-store, max-age=0",
      ]);
      expect(load).not.toHaveBeenCalled();
    };
    for (const variant of ["photo", "thumb"] as const) {
      await denied(get(photoPath(id, variant), id), 403);
      await denied(signed(id, variant, Date.now() - 121_000), 403);
      signIn(null);
      await denied(signed(id, variant), 401);
      signIn("bWorker1");
      await denied(signed(id, variant), 404);
      signIn("aWorker1");
      state.modules = [];
      await denied(signed(id, variant), 404);
      state.modules = ["announcements"];
    }
    const query = signPath(urlKey, photoPath(id, "thumb")).split("?")[1];
    await denied(get(`${photoPath(id, "photo")}?${query}`, id), 403);
    await t.owner.update(announcements).set({ expiresOn: "2020-01-01" });
    await denied(signed(id, "photo"), 404);
    await t.owner.update(announcements).set({ expiresOn: null });
    // Gültige Adresse, aber das Bild wurde inzwischen ersetzt bzw. der Aushang gelöscht.
    await t.owner.update(announcements).set({ photoId: randomUUID() });
    await denied(signed(id, "photo"), 404);
    await t.owner.delete(announcements);
    await denied(signed(id, "thumb"), 404);
  });
});
