import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { announcements } from "../src/schema";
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
