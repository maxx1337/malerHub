import { randomUUID } from "node:crypto";
import { ForbiddenError, tenantContextFromSession } from "@malerhub/auth";
import { auditLog, reports, rolePermissions, type TenantContext, userPermissions } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listReports, setReportStatus } from "@/modules/reports/service";
import { loadRights, normalizeGrants, saveRoleGrants, saveUserGrants } from "./rights";

let t: TestDatabase;
const admin = seedContext("aAdmin");
const worker = SEED.users.aWorker1;

beforeAll(async () => {
  t = await createTestDatabase();
});
beforeEach(async () => {
  await t.owner.delete(userPermissions);
  await t.owner.delete(rolePermissions);
});
afterAll(async () => {
  await t?.close();
});

/** Kontext wie nach der Anmeldung (mit freigeschalteten Rechten aus der Datenbank). */
async function sessionContext(key: keyof typeof SEED.users): Promise<TenantContext> {
  const ctx = seedContext(key);
  const result = await tenantContextFromSession(t.app, {
    user: { id: ctx.userId, tenantId: ctx.tenantId, roleKey: ctx.role, status: "active" },
  });
  if (!result) throw new Error("kein Kontext");
  return result;
}

describe("Rechte pflegen", () => {
  it("nur Admin", async () => {
    for (const key of ["aOffice", "aManagement", "aWorker1"] as const) {
      await expect(loadRights(t.app, seedContext(key))).rejects.toThrow(ForbiddenError);
      await expect(saveRoleGrants(t.app, seedContext(key), "worker", ["reports.view"])).rejects.toThrow(
        ForbiddenError,
      );
    }
  });

  it("Rolle: ersetzt die Freischaltungen, ergänzt eingeschlossene, protokolliert ohne Personendaten", async () => {
    expect(await saveRoleGrants(t.app, admin, "worker", ["reports.manage", "audit.view", "quatsch"])).toEqual(
      {
        ok: true,
      },
    );
    expect((await loadRights(t.app, admin)).roles.worker).toEqual(["reports.view", "reports.manage"]);
    await saveRoleGrants(t.app, admin, "worker", []);
    expect((await loadRights(t.app, admin)).roles.worker).toEqual([]);
    const [entry] = await t.owner
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "role_permission"), eq(auditLog.entityId, "worker")));
    expect(entry?.details).toEqual({ permissions: ["reports.view", "reports.manage"] });
  });

  it("Rolle Admin oder Büro lässt sich nicht erweitern", async () => {
    expect((await saveRoleGrants(t.app, admin, "office", ["reports.view"])).ok).toBe(false);
    expect((await saveRoleGrants(t.app, admin, "admin", ["reports.view"])).ok).toBe(false);
  });

  it("Person: nur Geschäftsführung und Baustelle im eigenen Betrieb", async () => {
    expect((await saveUserGrants(t.app, admin, SEED.users.aOffice.id, ["license.review"])).ok).toBe(false);
    expect((await saveUserGrants(t.app, admin, SEED.users.bWorker1.id, ["license.review"])).ok).toBe(false);
    expect(await saveUserGrants(t.app, admin, worker.id, ["license.review"])).toEqual({ ok: true });
    const person = (await loadRights(t.app, admin)).people.find((p) => p.id === worker.id);
    expect(person?.grants).toEqual(["license.view", "license.review"]);
    expect((await loadRights(t.app, admin)).people.map((p) => p.role)).not.toContain("office");
  });

  it("normalizeGrants: unbekannte Werte weg, feste Reihenfolge", () => {
    expect(normalizeGrants(["license.review", "x", "reports.view"])).toEqual([
      "reports.view",
      "license.view",
      "license.review",
    ]);
  });
});

describe("Wirkung", () => {
  it("Baustelle mit Zuständigkeit „Meldungen erledigen“ sieht und erledigt Meldungen anderer", async () => {
    const office = seedContext("aOffice");
    const [report] = await t.app.withTenant(office, (tx) =>
      tx
        .insert(reports)
        .values({
          tenantId: office.tenantId,
          createdBy: office.userId,
          kind: "material",
          text: "Farbe fehlt",
          idempotencyKey: randomUUID(),
        })
        .returning({ id: reports.id }),
    );
    if (!report) throw new Error("keine Meldung");

    const before = await sessionContext("aWorker1");
    await expect(listReports(t.app, before, { status: "open" })).rejects.toThrow(ForbiddenError);

    await saveUserGrants(t.app, admin, worker.id, ["reports.manage"]);
    const after = await sessionContext("aWorker1");
    const open = await listReports(t.app, after, { status: "open" });
    expect(open.map((r) => r.text)).toContain("Farbe fehlt");
    expect((await setReportStatus(t.app, after, { reportId: report.id, status: "done" })).ok).toBe(true);

    // Andere Baustelle ohne Freischaltung: weiter nur eigene.
    await expect(listReports(t.app, await sessionContext("aWorker2"), { status: "open" })).rejects.toThrow(
      ForbiddenError,
    );
  });
});
