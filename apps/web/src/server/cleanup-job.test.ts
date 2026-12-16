import { auditLog, invitations, pushSubscriptions, sessions, tenants, users } from "@malerhub/db";
import { createTestDatabase, SEED, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runCleanup } from "./cleanup-job";
import type { JobsDatabase } from "./db";

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

describe("Aufräum-Job", () => {
  it("löscht Abgelaufenes und Push-Abos gesperrter Personen, sonst nichts", async () => {
    const a = SEED.tenants.a.id;
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 3_600_000);
    const w1 = SEED.users.aWorker1.id;
    const w2 = SEED.users.aWorker2.id;
    await t.owner.insert(sessions).values([
      { tenantId: a, userId: w1, token: "alt", expiresAt: past },
      { tenantId: a, userId: w1, token: "neu", expiresAt: future },
    ]);
    await t.owner.insert(invitations).values([
      { tenantId: a, userId: w1, tokenHash: "x1", expiresAt: past },
      { tenantId: a, userId: w1, tokenHash: "x2", expiresAt: past, usedAt: past },
    ]);
    await t.owner.insert(pushSubscriptions).values([
      { tenantId: a, userId: w1, endpoint: "https://push.example.test/1", p256dh: "p", auth: "a" },
      { tenantId: a, userId: w2, endpoint: "https://push.example.test/2", p256dh: "p", auth: "a" },
    ]);
    await t.owner.update(users).set({ status: "disabled" }).where(eq(users.id, w2));

    expect(await runCleanup(t.jobs)).toEqual({
      tenants: 2,
      sessions: 1,
      invitations: 1,
      pushSubscriptions: 1,
      auditEntries: 0,
    });
    expect((await t.owner.select().from(sessions)).map((s) => s.token)).toEqual(["neu"]);
    expect((await t.owner.select().from(invitations)).map((i) => i.tokenHash)).toEqual(["x2"]);
    expect((await t.owner.select().from(pushSubscriptions)).map((p) => p.userId)).toEqual([w1]);
    // zweiter Lauf ändert nichts (idempotent)
    expect(await runCleanup(t.jobs)).toEqual({
      tenants: 2,
      sessions: 0,
      invitations: 0,
      pushSubscriptions: 0,
      auditEntries: 0,
    });
    expect((await t.owner.select().from(sessions)).length).toBe(1);
  });

  it("löscht Audit-Einträge älter als 12 Monate in allen Betrieben, neuere bleiben", async () => {
    const day = 24 * 60 * 60 * 1000;
    const entry = (tenantId: string, entityId: string, ageDays: number) => ({
      tenantId,
      action: "view" as const,
      entityType: "cleanup-test",
      entityId,
      occurredAt: new Date(Date.now() - ageDays * day),
    });
    await t.owner
      .insert(auditLog)
      .values([
        entry(SEED.tenants.a.id, "a-alt", 400),
        entry(SEED.tenants.a.id, "a-11-monate", 335),
        entry(SEED.tenants.b.id, "b-alt", 366),
        entry(SEED.tenants.b.id, "b-neu", 0),
      ]);
    const remaining = async () =>
      (await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "cleanup-test")))
        .map((r) => r.entityId)
        .sort();

    expect((await runCleanup(t.jobs)).auditEntries).toBe(2);
    expect(await remaining()).toEqual(["a-11-monate", "b-neu"]);
    // zweiter Lauf ändert nichts (idempotent)
    expect((await runCleanup(t.jobs)).auditEntries).toBe(0);
    expect(await remaining()).toEqual(["a-11-monate", "b-neu"]);
  });

  it("Löschfristen gelten auch in gesperrten Betrieben", async () => {
    const a = SEED.tenants.a.id;
    const w1 = SEED.users.aWorker1.id;
    await t.owner.insert(auditLog).values({
      tenantId: a,
      action: "view",
      entityType: "cleanup-gesperrt",
      entityId: "a-alt",
      occurredAt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000),
    });
    await t.owner
      .insert(sessions)
      .values({ tenantId: a, userId: w1, token: "gesperrt-alt", expiresAt: new Date(Date.now() - 60_000) });
    const [tenant] = await t.owner.select().from(tenants).where(eq(tenants.id, a));
    await t.owner.update(tenants).set({ status: "suspended" }).where(eq(tenants.id, a));
    try {
      const summary = await runCleanup(t.jobs);
      expect(summary.tenants).toBe(2);
      expect(summary.auditEntries).toBe(1);
      expect(summary.sessions).toBe(1);
      expect(
        await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "cleanup-gesperrt")),
      ).toEqual([]);
    } finally {
      await t.owner
        .update(tenants)
        .set({ status: tenant?.status ?? "active" })
        .where(eq(tenants.id, a));
    }
  });

  it("Fehler in einem Betrieb bricht die übrigen nicht ab, der Lauf gilt als fehlgeschlagen", async () => {
    const a = SEED.tenants.a.id;
    const b = SEED.tenants.b.id;
    await t.owner.insert(auditLog).values({
      tenantId: b,
      action: "view",
      entityType: "cleanup-fehler",
      entityId: "b-alt",
      occurredAt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000),
    });
    const failingA: JobsDatabase = {
      activeTenants: (moduleId) => t.jobs.activeTenants(moduleId),
      allTenants: async () => [a, b],
      withTenant: (tenantId, fn) =>
        tenantId === a ? Promise.reject(new Error("geheimer Inhalt")) : t.jobs.withTenant(tenantId, fn),
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(runCleanup(failingA)).rejects.toThrow("Aufräumen: 1 Betrieb(e) fehlgeschlagen");
      expect(errors).toHaveBeenCalledTimes(1);
      expect(String(errors.mock.calls[0]?.[0])).not.toContain("geheimer Inhalt");
    } finally {
      errors.mockRestore();
    }
    expect(await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "cleanup-fehler"))).toEqual(
      [],
    );
  });
});
