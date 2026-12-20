import {
  GRANTABLE_PERMISSIONS,
  GRANTABLE_ROLES,
  ROLE_KEYS,
  rolePermissions,
  userPermissions,
} from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { can, isGrantable, PERMISSIONS, roleHas, withImplied } from "../src/permissions";
import { tenantContextFromSession } from "../src/session";

/**
 * Freischaltbare Rechte (ADR 0031): App-Prüfung, Obergrenze und Gleichlauf mit der SQL-Funktion
 * `app_permission_grants()` (Liste und Abhängigkeiten stehen dort als Literale).
 */

let t: TestDatabase;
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

const sessionOf = (key: keyof typeof SEED.users) => {
  const ctx = seedContext(key);
  return { user: { id: ctx.userId, tenantId: ctx.tenantId, roleKey: ctx.role, status: "active" } };
};

describe("Obergrenze", () => {
  it("jedes freischaltbare Recht ist ein bekanntes Recht, das Admin und Büro immer haben", () => {
    for (const p of GRANTABLE_PERMISSIONS) {
      expect(Object.keys(PERMISSIONS)).toContain(p);
      expect(roleHas("admin", p)).toBe(true);
      expect(roleHas("office", p)).toBe(true);
    }
  });

  it("Protokoll, Personen, Importe und Rechte-Pflege sind nie freischaltbar", () => {
    for (const p of ["audit.view", "users.manage", "users.delete", "imports.manage", "permissions.manage"]) {
      for (const role of ROLE_KEYS) expect(isGrantable(role, p)).toBe(false);
    }
  });

  it("can: Freischaltung wirkt nur innerhalb der Obergrenze", () => {
    expect(can({ role: "worker" }, "license.review")).toBe(false);
    expect(can({ role: "worker", grants: ["license.review"] }, "license.review")).toBe(true);
    // Manipulierte oder veraltete Liste: nicht freischaltbare Rechte bleiben gesperrt.
    expect(can({ role: "management", grants: ["audit.view"] }, "audit.view")).toBe(false);
    expect(can({ role: "worker", grants: ["users.manage"] }, "users.manage")).toBe(false);
  });

  it("Rollen sind Admin, Büro, Geschäftsführung, Baustelle; freischaltbar nur die letzten beiden", () => {
    expect([...GRANTABLE_ROLES]).toEqual(["management", "worker"]);
  });
});

describe("Gleichlauf mit der Datenbank", () => {
  it("app_permission_grants liefert je Recht dasselbe wie withImplied", async () => {
    const worker = SEED.users.aWorker1;
    for (const p of GRANTABLE_PERMISSIONS) {
      await t.owner.delete(userPermissions);
      await t.owner
        .insert(userPermissions)
        .values({ tenantId: SEED.tenants.a.id, userId: worker.id, permission: p });
      const ctx = await tenantContextFromSession(t.app, sessionOf("aWorker1"));
      expect(ctx?.grants, p).toEqual(withImplied([p]).sort());
    }
  });

  it("Sitzung ohne Freischaltung: Kontext wie bisher", async () => {
    expect(await tenantContextFromSession(t.app, sessionOf("aWorker1"))).toEqual(seedContext("aWorker1"));
  });

  it("Freischaltung für die Rolle landet im Kontext aller Personen dieser Rolle", async () => {
    await t.owner
      .insert(rolePermissions)
      .values({ tenantId: SEED.tenants.a.id, roleKey: "management", permission: "reports.manage" });
    const ctx = await tenantContextFromSession(t.app, sessionOf("aManagement"));
    expect(ctx?.grants).toEqual(["reports.view", "reports.manage"].sort());
    expect(ctx && can(ctx, "reports.manage")).toBe(true);
    expect((await tenantContextFromSession(t.app, sessionOf("bManagement")))?.grants).toBeUndefined();
  });
});
