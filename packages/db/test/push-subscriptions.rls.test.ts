import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pushSubscriptions } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  queryRows,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const endpointOf = (key: SeedUserKey) => `https://push.example.test/${key}`;

async function subscribe(key: SeedUserKey) {
  const ctx = seedContext(key);
  await t.app.withTenant(ctx, (tx) =>
    tx.insert(pushSubscriptions).values({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      endpoint: endpointOf(key),
      p256dh: "p256dh",
      auth: "auth",
    }),
  );
}

const visibleEndpoints = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) =>
      tx.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions),
    )
    .then((rows) => rows.map((r) => r.endpoint).sort());

beforeAll(async () => {
  t = await createTestDatabase();
  for (const key of ["aAdmin", "aWorker1", "aWorker2", "bWorker1"] as const) await subscribe(key);
});
afterAll(async () => {
  await t?.close();
});

describe("push_subscriptions", () => {
  it("jede Person sieht nur eigene Abos – auch Admin, Büro und Geschäftsführung", async () => {
    expect(await visibleEndpoints("aWorker1")).toEqual([endpointOf("aWorker1")]);
    expect(await visibleEndpoints("aAdmin")).toEqual([endpointOf("aAdmin")]);
    expect(await visibleEndpoints("aOffice")).toEqual([]);
    expect(await visibleEndpoints("aManagement")).toEqual([]);
    expect(await visibleEndpoints("bWorker1")).toEqual([endpointOf("bWorker1")]);
  });

  it("Abo für andere Person oder anderen Mandanten anlegen scheitert", async () => {
    const ctx = seedContext("aOffice");
    const insert = (tenantId: string, userId: string, endpoint: string) =>
      t.app.withTenant(ctx, (tx) =>
        tx.insert(pushSubscriptions).values({ tenantId, userId, endpoint, p256dh: "x", auth: "x" }),
      );
    await expectDbError(
      insert(ctx.tenantId, SEED.users.aWorker1.id, "https://push.example.test/fremd"),
      /row-level security/,
    );
    await expectDbError(
      insert(SEED.tenants.b.id, ctx.userId, "https://push.example.test/mandant-b"),
      /row-level security/,
    );
  });

  it("fremde Abos lassen sich nicht löschen, eigene schon", async () => {
    const deleted = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.delete(pushSubscriptions).returning({ endpoint: pushSubscriptions.endpoint }),
    );
    expect(deleted.map((r) => r.endpoint)).toEqual([endpointOf("aAdmin")]);
    expect(await visibleEndpoints("aWorker1")).toEqual([endpointOf("aWorker1")]);
    expect(await visibleEndpoints("bWorker1")).toEqual([endpointOf("bWorker1")]);
  });

  it("ändern ist nicht erlaubt (kein UPDATE-Recht)", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aWorker1"), (tx) =>
        tx
          .update(pushSubscriptions)
          .set({ auth: "neu" })
          .where(eq(pushSubscriptions.userId, SEED.users.aWorker1.id)),
      ),
      /permission denied/,
    );
  });

  it("Abos werden mit der Person gelöscht (Owner-Prüfung)", async () => {
    const rows = await queryRows<{ n: number }>(
      t.owner,
      sql`select count(*)::int as n from pg_constraint where conname = 'push_subscriptions_user_id_users_id_fk' and confdeltype = 'c'`,
    );
    expect(rows[0]?.n).toBe(1);
  });
});
