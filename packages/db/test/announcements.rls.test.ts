import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  announcementFileDeletions,
  announcementRequests,
  announcements,
  userPermissions,
} from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const DENIED = /permission denied|row-level security/;

const visible = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ title: announcements.title }).from(announcements))
    .then((rows) => rows.map((r) => r.title).sort());

const post = (key: SeedUserKey, values: Partial<typeof announcements.$inferInsert> = {}) => {
  const ctx = seedContext(key);
  return t.app.withTenant(ctx, (tx) =>
    tx
      .insert(announcements)
      .values({ tenantId: ctx.tenantId, title: `von ${key}`, body: "Text", ...values })
      .returning({ id: announcements.id }),
  );
};

beforeAll(async () => {
  t = await createTestDatabase();
  await post("aOffice", { title: "A Büro" });
  await post("aAdmin", { title: "A abgelaufen", expiresOn: "2020-01-01" });
  await post("bOffice", { title: "B Büro" });
});
afterAll(async () => {
  await t?.close();
});

describe("announcements (RLS)", () => {
  it("alle im Betrieb lesen, anderer Betrieb nicht", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement", "aWorker1"] as const) {
      expect(await visible(key)).toEqual(["A Büro", "A abgelaufen"]);
    }
    expect(await visible("bWorker1")).toEqual(["B Büro"]);
  });

  it("nur Admin und Büro schreiben, nur im eigenen Betrieb", async () => {
    await expectDbError(post("aWorker1"), DENIED);
    await expectDbError(post("aManagement"), DENIED);
    await expectDbError(post("aOffice", { tenantId: B }), DENIED);
    // Push-Vermerk setzt nur der Job.
    await expectDbError(post("aOffice", { notifiedAt: new Date() }), DENIED);

    const updatedByWorker = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx.update(announcements).set({ title: "x" }).returning({ id: announcements.id }),
    );
    expect(updatedByWorker).toEqual([]);
    const deletedByManagement = await t.app.withTenant(seedContext("aManagement"), (tx) =>
      tx.delete(announcements).returning({ id: announcements.id }),
    );
    expect(deletedByManagement).toEqual([]);
    // Büro A erreicht B nicht.
    const crossTenant = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx.update(announcements).set({ pinned: true }).where(eq(announcements.title, "B Büro")).returning(),
    );
    expect(crossTenant).toEqual([]);
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) =>
        tx.update(announcements).set({ notifiedAt: new Date() }),
      ),
      DENIED,
    );
  });

  it("Büro ändert und löscht im eigenen Betrieb", async () => {
    const [row] = await post("aOffice", { title: "zum Löschen" });
    const changed = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx
        .update(announcements)
        .set({ pinned: true })
        .where(eq(announcements.id, row?.id ?? ""))
        .returning({ pinned: announcements.pinned }),
    );
    expect(changed).toEqual([{ pinned: true }]);
    const deleted = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx
        .delete(announcements)
        .where(eq(announcements.id, row?.id ?? ""))
        .returning({ id: announcements.id }),
    );
    expect(deleted).toHaveLength(1);
  });

  it("„erneut benachrichtigen“ setzen nur Büro und Admin im eigenen Betrieb", async () => {
    const set = (key: SeedUserKey) =>
      t.app.withTenant(seedContext(key), (tx) =>
        tx
          .update(announcements)
          .set({ reannouncedAt: new Date() })
          .where(eq(announcements.tenantId, A))
          .returning({ id: announcements.id }),
      );
    for (const key of ["aWorker1", "aManagement", "bOffice"] as const) expect(await set(key)).toEqual([]);
    expect((await set("aOffice")).length).toBeGreaterThan(0);
    await t.owner.update(announcements).set({ reannouncedAt: null });
  });

  it("Job: vermerkt, löscht nur abgelaufene im jeweiligen Betrieb", async () => {
    const notified = await t.jobs.withTenant(A, (tx) =>
      tx.update(announcements).set({ notifiedAt: new Date() }).returning({ id: announcements.id }),
    );
    expect(notified).toHaveLength(2);
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.update(announcements).set({ title: "x" })),
      DENIED,
    );
    const deleted = await t.jobs.withTenant(A, (tx) =>
      tx.delete(announcements).returning({ title: announcements.title }),
    );
    expect(deleted).toEqual([{ title: "A abgelaufen" }]);
    expect(await visible("bWorker1")).toEqual(["B Büro"]);
  });
});

describe("Bild am Aushang (RLS, Constraints)", () => {
  const photo = (tenantId = A) => ({
    photoId: randomUUID(),
    photoKey: `announcements/${tenantId}/${randomUUID()}/bild.jpg`,
    thumbKey: `announcements/${tenantId}/${randomUUID()}/vorschau.jpg`,
    photoByteSize: 10_485_760,
    photoAlt: "Lageplan",
  });
  const setPhoto = (key: SeedUserKey, id: string, values: Partial<typeof announcements.$inferInsert>) =>
    t.app.withTenant(seedContext(key), (tx) =>
      tx
        .update(announcements)
        .set(values)
        .where(eq(announcements.id, id))
        .returning({ id: announcements.id }),
    );

  it("Büro ändert Bild und Stand, andere Rollen erst mit Freischaltung, andere Betriebe nie", async () => {
    const id = (await post("aOffice", { title: "mit Bild", ...photo() }))[0]?.id ?? "";
    expect(await setPhoto("aOffice", id, { ...photo(), revision: 1 })).toHaveLength(1);
    for (const key of ["aWorker1", "aManagement", "bOffice"] as const)
      expect(await setPhoto(key, id, photo())).toEqual([]);
    await t.owner.insert(userPermissions).values({
      tenantId: A,
      userId: SEED.users.aManagement.id,
      permission: "announcements.manage",
    });
    expect(await setPhoto("aManagement", id, photo())).toHaveLength(1);
    await t.owner.delete(userPermissions);
    expect(await setPhoto("aManagement", id, photo())).toEqual([]);
    await expectDbError(setPhoto("aOffice", id, { notifiedAt: new Date() }), DENIED);
  });

  it("Bild nur vollständig, mit Beschreibung und bis 10 MiB", async () => {
    const full = photo();
    for (const broken of [
      { ...full, photoAlt: null },
      { ...full, thumbKey: null },
      { ...full, photoAlt: "   " },
      { ...full, photoByteSize: 10_485_761 },
      { photoAlt: "ohne Bild" },
    ])
      await expectDbError(post("aOffice", broken), /violates check constraint/);
  });

  it("verarbeitete Uploads: je Betrieb eindeutig, nur mit Schreibrecht, nie löschbar", async () => {
    const idempotencyKey = randomUUID();
    const add = (key: SeedUserKey, tenantId = seedContext(key).tenantId) =>
      t.app.withTenant(seedContext(key), (tx) =>
        tx.insert(announcementRequests).values({ tenantId, idempotencyKey }),
      );
    const seen = (key: SeedUserKey) =>
      t.app.withTenant(seedContext(key), (tx) => tx.select().from(announcementRequests));
    await add("aOffice");
    await add("bOffice");
    await expectDbError(add("aAdmin"), /duplicate key/);
    await expectDbError(add("aWorker1"), DENIED);
    await expectDbError(add("aOffice", B), DENIED);
    expect((await seen("aAdmin")).map((r) => r.tenantId)).toEqual([A]);
    expect(await seen("aWorker1")).toEqual([]);
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) => tx.delete(announcementRequests)),
      DENIED,
    );
  });

  it("Löschaufträge: App trägt nur eigene Aushang-Dateien ein, Job arbeitet je Betrieb ab", async () => {
    const add = (key: SeedUserKey, storageKey: string, tenantId = seedContext(key).tenantId) =>
      t.app.withTenant(seedContext(key), (tx) =>
        tx.insert(announcementFileDeletions).values({ tenantId, storageKey }),
      );
    await add("aOffice", `announcements/${A}/x/bild.jpg`);
    await add("bOffice", `announcements/${B}/x/bild.jpg`);
    await expectDbError(add("aOffice", `announcements/${B}/y/bild.jpg`), /violates check constraint/);
    await expectDbError(add("aOffice", `reports/${A}/y.jpg`), /violates check constraint/);
    await expectDbError(add("aOffice", `announcements/${B}/y/bild.jpg`, B), DENIED);
    await expectDbError(add("aWorker1", `announcements/${A}/y/bild.jpg`), DENIED);
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) => tx.select().from(announcementFileDeletions)),
      DENIED,
    );
    const done = await t.jobs.withTenant(A, (tx) =>
      tx.delete(announcementFileDeletions).returning({ key: announcementFileDeletions.storageKey }),
    );
    expect(done).toEqual([{ key: `announcements/${A}/x/bild.jpg` }]);
  });
});
