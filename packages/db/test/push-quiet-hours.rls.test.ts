import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pushQuietHours } from "../src/schema";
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

async function save(key: SeedUserKey, startMinute: number) {
  const ctx = seedContext(key);
  await t.app.withTenant(ctx, (tx) =>
    tx
      .insert(pushQuietHours)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, startMinute })
      .onConflictDoUpdate({ target: pushQuietHours.userId, set: { startMinute, updatedAt: sql`now()` } }),
  );
}

const visible = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ userId: pushQuietHours.userId }).from(pushQuietHours))
    .then((rows) => rows.map((r) => r.userId).sort());

beforeAll(async () => {
  t = await createTestDatabase();
  for (const key of ["aAdmin", "aWorker1", "bWorker1"] as const) await save(key, 1200);
});
afterAll(async () => {
  await t?.close();
});

describe("push_quiet_hours", () => {
  it("jede Person sieht nur die eigene Einstellung, auch Admin", async () => {
    expect(await visible("aAdmin")).toEqual([SEED.users.aAdmin.id]);
    expect(await visible("aWorker1")).toEqual([SEED.users.aWorker1.id]);
    expect(await visible("aOffice")).toEqual([]);
    expect(await visible("bWorker1")).toEqual([SEED.users.bWorker1.id]);
  });

  it("eigene ändern geht, fremde nicht; für andere oder mit held_at anlegen scheitert", async () => {
    await save("aWorker1", 1260);
    const ctx = seedContext("aAdmin");
    const updated = await t.app.withTenant(ctx, (tx) =>
      tx
        .update(pushQuietHours)
        .set({ enabled: false })
        .where(eq(pushQuietHours.userId, SEED.users.aWorker1.id))
        .returning({ userId: pushQuietHours.userId }),
    );
    expect(updated).toEqual([]);
    const insert = (values: Partial<typeof pushQuietHours.$inferInsert>) =>
      t.app.withTenant(ctx, (tx) =>
        tx
          .insert(pushQuietHours)
          .values({ tenantId: ctx.tenantId, userId: SEED.users.aOffice.id, ...values }),
      );
    await expectDbError(insert({}), /row-level security/);
    await expectDbError(
      insert({ tenantId: SEED.tenants.b.id, userId: ctx.userId }),
      /row-level security|duplicate/,
    );
    const office = seedContext("aOffice");
    await expectDbError(
      t.app.withTenant(office, (tx) =>
        tx.insert(pushQuietHours).values({ tenantId: A, userId: office.userId, heldAt: new Date() }),
      ),
      /row-level security/,
    );
  });

  it("App darf held_at nicht setzen und nichts löschen; Minuten werden geprüft", async () => {
    const ctx = seedContext("aWorker1");
    await expectDbError(
      t.app.withTenant(ctx, (tx) => tx.update(pushQuietHours).set({ heldAt: new Date() })),
      /permission denied/,
    );
    await expectDbError(
      t.app.withTenant(ctx, (tx) => tx.delete(pushQuietHours)),
      /permission denied/,
    );
    await expectDbError(
      t.app.withTenant(ctx, (tx) => tx.update(pushQuietHours).set({ startMinute: 1440 })),
      /push_quiet_hours_minutes_ck/,
    );
  });

  it("Job-Dienst liest den Betrieb, vermerkt held_at, legt nur für Personen des Betriebs an", async () => {
    const rows = await t.jobs.withTenant(A, (tx) =>
      tx.select({ userId: pushQuietHours.userId }).from(pushQuietHours),
    );
    expect(rows.map((r) => r.userId).sort()).toEqual([SEED.users.aAdmin.id, SEED.users.aWorker1.id].sort());
    const held = new Date("2026-12-17T21:00:00Z");
    await t.jobs.withTenant(A, (tx) =>
      tx
        .insert(pushQuietHours)
        .values({ tenantId: A, userId: SEED.users.aOffice.id, heldAt: held })
        .onConflictDoUpdate({ target: pushQuietHours.userId, set: { heldAt: held } }),
    );
    await expectDbError(
      t.jobs.withTenant(A, (tx) =>
        tx.insert(pushQuietHours).values({ tenantId: A, userId: SEED.users.bOffice.id, heldAt: held }),
      ),
      /row-level security/,
    );
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.update(pushQuietHours).set({ enabled: false })),
      /permission denied/,
    );
    const b = await t.jobs.withTenant(SEED.tenants.b.id, (tx) =>
      tx.select({ userId: pushQuietHours.userId }).from(pushQuietHours),
    );
    expect(b.map((r) => r.userId)).toEqual([SEED.users.bWorker1.id]);
  });
});
