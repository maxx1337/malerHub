import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type PushTopic, pushMutes } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;

async function mute(key: SeedUserKey, topic: PushTopic) {
  const ctx = seedContext(key);
  await t.app.withTenant(ctx, (tx) =>
    tx.insert(pushMutes).values({ tenantId: ctx.tenantId, userId: ctx.userId, topic }).onConflictDoNothing(),
  );
}

const visible = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) =>
      tx.select({ userId: pushMutes.userId, topic: pushMutes.topic }).from(pushMutes),
    )
    .then((rows) => rows.map((r) => `${r.userId}:${r.topic}`).sort());

beforeAll(async () => {
  t = await createTestDatabase();
  await mute("aAdmin", "reports-new");
  await mute("aWorker1", "announcements");
  await mute("aWorker2", "reports-done");
  await mute("bWorker1", "announcements");
});
afterAll(async () => {
  await t?.close();
});

describe("push_mutes", () => {
  it("jede Person sieht nur die eigenen Einstellungen, auch Admin", async () => {
    expect(await visible("aAdmin")).toEqual([`${SEED.users.aAdmin.id}:reports-new`]);
    expect(await visible("aWorker1")).toEqual([`${SEED.users.aWorker1.id}:announcements`]);
    expect(await visible("aOffice")).toEqual([]);
    expect(await visible("bWorker1")).toEqual([`${SEED.users.bWorker1.id}:announcements`]);
  });

  it("für andere Person oder anderen Mandanten setzen scheitert; unbekanntes Thema scheitert", async () => {
    const ctx = seedContext("aAdmin");
    const insert = (tenantId: string, userId: string, topic = "announcements") =>
      t.app.withTenant(ctx, (tx) =>
        tx.insert(pushMutes).values({ tenantId, userId, topic: topic as PushTopic }),
      );
    await expectDbError(insert(ctx.tenantId, SEED.users.aWorker2.id), /row-level security/);
    await expectDbError(insert(SEED.tenants.b.id, ctx.userId), /row-level security/);
    await expectDbError(insert(ctx.tenantId, ctx.userId, "fuehrerschein"), /push_mutes_topic_ck/);
  });

  it("nur eigene löschen; fremde bleiben, ändern ist nicht erlaubt", async () => {
    const removed = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.delete(pushMutes).returning({ userId: pushMutes.userId }),
    );
    expect(removed).toEqual([{ userId: SEED.users.aAdmin.id }]);
    expect(await visible("aWorker1")).toHaveLength(1);
    await expectDbError(
      t.app.withTenant(seedContext("aWorker1"), (tx) => tx.update(pushMutes).set({ topic: "reports-new" })),
      /permission denied/,
    );
  });

  it("Job-Dienst liest nur Einstellungen des gesetzten Betriebs und darf nichts ändern", async () => {
    const rows = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx.select({ userId: pushMutes.userId }).from(pushMutes),
    );
    expect(rows.map((r) => r.userId).sort()).toEqual([SEED.users.aWorker1.id, SEED.users.aWorker2.id].sort());
    await expectDbError(
      t.jobs.withTenant(SEED.tenants.a.id, (tx) => tx.delete(pushMutes)),
      /permission denied/,
    );
  });
});
