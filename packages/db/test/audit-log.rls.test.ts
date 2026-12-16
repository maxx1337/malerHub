import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLog } from "../src/schema";
import { createTestDatabase, expectDbError, SEED, seedContext, type TestDatabase } from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const DAY = 24 * 60 * 60 * 1000;
const DENIED = /permission denied|row-level security/i;

/** Einträge mit festem Alter über den Owner anlegen (App kann `occurred_at` nicht setzen). */
async function entry(tenantId: string, entityId: string, ageDays: number) {
  await t.owner.insert(auditLog).values({
    tenantId,
    actorUserId: null,
    action: "view",
    entityType: "loeschfrist-test",
    entityId,
    occurredAt: new Date(Date.now() - ageDays * DAY),
  });
}

const remaining = () =>
  t.owner
    .select({ entityId: auditLog.entityId })
    .from(auditLog)
    .where(eq(auditLog.entityType, "loeschfrist-test"))
    .then((rows) => rows.map((r) => r.entityId).sort());

beforeAll(async () => {
  t = await createTestDatabase();
  await entry(A, "a-alt", 400);
  await entry(A, "a-11-monate", 335);
  await entry(A, "a-neu", 1);
  await entry(B, "b-alt", 400);
  await entry(B, "b-neu", 1);
});
afterAll(async () => {
  await t?.close();
});

describe("audit_log Löschfrist", () => {
  it("App löscht nie, auch Admin nicht und auch keine alten Einträge", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx.delete(auditLog).where(eq(auditLog.entityId, "a-alt")),
      ),
      /permission denied/i,
    );
    expect(await remaining()).toEqual(["a-11-monate", "a-alt", "a-neu", "b-alt", "b-neu"]);
  });

  it("Job sieht nur abgelaufene Einträge des eigenen Betriebs", async () => {
    const seen = await t.jobs.withTenant(A, (tx) =>
      tx
        .select({ id: auditLog.id })
        .from(auditLog)
        .where(inArray(auditLog.tenantId, [A, B])),
    );
    expect(seen).toHaveLength(1);
  });

  it("Job liest keine Inhalte (Person, Details)", async () => {
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.select({ actor: auditLog.actorUserId }).from(auditLog)),
      /permission denied/i,
    );
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.select({ details: auditLog.details }).from(auditLog)),
      /permission denied/i,
    );
  });

  it("Job ändert und schreibt nicht", async () => {
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.update(auditLog).set({ action: "delete" })),
      DENIED,
    );
    await expectDbError(
      t.jobs.withTenant(A, (tx) =>
        tx.insert(auditLog).values({ tenantId: A, action: "view", entityType: "loeschfrist-test" }),
      ),
      DENIED,
    );
  });

  it("Job löscht nur Einträge älter als 12 Monate, nur im eigenen Betrieb", async () => {
    // Ohne Filter: die Policy lässt nur Alte des eigenen Betriebs durch.
    const deleted = await t.jobs.withTenant(A, (tx) => tx.delete(auditLog).returning({ id: auditLog.id }));
    expect(deleted).toHaveLength(1);
    expect(await remaining()).toEqual(["a-11-monate", "a-neu", "b-alt", "b-neu"]);
  });
});
