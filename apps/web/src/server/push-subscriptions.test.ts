import { pushSubscriptions } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deletePushSubscription, isPushRegistered, storePushSubscription } from "./push-subscriptions";

let t: TestDatabase;
const worker = seedContext("aWorker1");
const other = seedContext("aWorker2");
const foreign = seedContext("bWorker1");

/** Erfundenes Abo im Format von `PushSubscription.toJSON()` (Push-Dienst von Google). */
const sub = (n: number) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/test-geraet-${n}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
});
const endpointsOf = async (userId: string) =>
  (
    await t.owner
      .select({ endpoint: pushSubscriptions.endpoint })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))
  ).map((r) => r.endpoint);

beforeAll(async () => {
  t = await createTestDatabase();
});
beforeEach(async () => {
  await t.owner.delete(pushSubscriptions);
});
afterAll(async () => {
  await t?.close();
});

describe("Push-Abos der eigenen Geräte", () => {
  it("speichern, abfragen, löschen", async () => {
    expect(await storePushSubscription(t.app, worker, sub(1))).toBe(true);
    // Zweimal speichern ist kein Fehler.
    expect(await storePushSubscription(t.app, worker, sub(1))).toBe(true);
    expect(await isPushRegistered(t.app, worker, sub(1).endpoint)).toBe(true);
    await deletePushSubscription(t.app, worker, sub(1).endpoint);
    expect(await isPushRegistered(t.app, worker, sub(1).endpoint)).toBe(false);
  });

  it("erneuertes Abo ersetzt das alte desselben Geräts", async () => {
    await storePushSubscription(t.app, worker, sub(1));
    expect(await storePushSubscription(t.app, worker, sub(2), sub(1).endpoint)).toBe(true);
    expect(await endpointsOf(SEED.users.aWorker1.id)).toEqual([sub(2).endpoint]);
  });

  it("fremde Abos: nicht sichtbar, nicht übernehmbar, nicht löschbar (auch nicht über `replaces`)", async () => {
    await storePushSubscription(t.app, other, sub(1));
    await storePushSubscription(t.app, foreign, sub(3));
    expect(await isPushRegistered(t.app, worker, sub(1).endpoint)).toBe(false);
    expect(await storePushSubscription(t.app, worker, sub(1))).toBe(false);
    await deletePushSubscription(t.app, worker, sub(1).endpoint);
    await deletePushSubscription(t.app, worker, sub(3).endpoint);
    await storePushSubscription(t.app, worker, sub(4), sub(1).endpoint);
    expect(await endpointsOf(SEED.users.aWorker2.id)).toEqual([sub(1).endpoint]);
    expect(await endpointsOf(SEED.users.bWorker1.id)).toEqual([sub(3).endpoint]);
  });

  it("ungültige Eingaben werden ignoriert", async () => {
    expect(
      await storePushSubscription(t.app, worker, {
        endpoint: "https://example.test/fremder-dienst",
        keys: sub(5).keys,
      }),
    ).toBe(false);
    expect(await isPushRegistered(t.app, worker, 42)).toBe(false);
    await expect(deletePushSubscription(t.app, worker, null)).resolves.toBeUndefined();
    expect(await endpointsOf(SEED.users.aWorker1.id)).toEqual([]);
  });
});
