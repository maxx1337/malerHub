import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inboxReads } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;

async function markSeen(key: SeedUserKey, seenAt = new Date("2026-12-01T08:00:00Z")) {
  const ctx = seedContext(key);
  await t.app.withTenant(ctx, (tx) =>
    tx
      .insert(inboxReads)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, inbox: "reports", seenAt })
      .onConflictDoUpdate({ target: [inboxReads.userId, inboxReads.inbox], set: { seenAt } }),
  );
}

const visibleUsers = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ userId: inboxReads.userId }).from(inboxReads))
    .then((rows) => rows.map((r) => r.userId).sort());

beforeAll(async () => {
  t = await createTestDatabase();
  for (const key of ["aAdmin", "aOffice", "aWorker1", "bAdmin"] as const) await markSeen(key);
});
afterAll(async () => {
  await t?.close();
});

describe("inbox_reads", () => {
  it("jede Person sieht nur den eigenen Zeitpunkt, auch Admin", async () => {
    expect(await visibleUsers("aAdmin")).toEqual([SEED.users.aAdmin.id]);
    expect(await visibleUsers("aWorker1")).toEqual([SEED.users.aWorker1.id]);
    expect(await visibleUsers("aManagement")).toEqual([]);
    expect(await visibleUsers("bAdmin")).toEqual([SEED.users.bAdmin.id]);
  });

  it("erneutes Ansehen aktualisiert den eigenen Zeitpunkt", async () => {
    const later = new Date("2026-12-02T09:00:00Z");
    await markSeen("aOffice", later);
    const rows = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx.select({ seenAt: inboxReads.seenAt }).from(inboxReads),
    );
    expect(rows).toEqual([{ seenAt: later }]);
  });

  it("Zeitpunkt für andere Person oder anderen Mandanten setzen scheitert", async () => {
    const ctx = seedContext("aAdmin");
    const insert = (tenantId: string, userId: string) =>
      t.app.withTenant(ctx, (tx) => tx.insert(inboxReads).values({ tenantId, userId, inbox: "andere" }));
    await expectDbError(insert(ctx.tenantId, SEED.users.aWorker1.id), /row-level security/);
    await expectDbError(insert(SEED.tenants.b.id, ctx.userId), /row-level security/);
  });

  it("fremde Zeitpunkte lassen sich nicht ändern, löschen ist nicht erlaubt", async () => {
    const updated = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx
        .update(inboxReads)
        .set({ seenAt: new Date("2030-01-01T00:00:00Z") })
        .where(eq(inboxReads.userId, SEED.users.aWorker1.id))
        .returning({ userId: inboxReads.userId }),
    );
    expect(updated).toEqual([]);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.delete(inboxReads)),
      /permission denied/,
    );
  });

  it("Job-Dienst liest nur Zeitpunkte des gesetzten Betriebs", async () => {
    const rows = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx.select({ userId: inboxReads.userId }).from(inboxReads),
    );
    expect(rows.map((r) => r.userId).sort()).toEqual(
      [SEED.users.aAdmin.id, SEED.users.aOffice.id, SEED.users.aWorker1.id].sort(),
    );
  });
});
