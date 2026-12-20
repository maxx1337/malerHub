import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { announcements, reports, rolePermissions, userPermissions, users } from "../src/schema";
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
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const DENIED = /permission denied|row-level security|violates check constraint/;

const as = <T>(key: SeedUserKey, fn: Parameters<TestDatabase["app"]["withTenant"]>[1]) =>
  t.app.withTenant(seedContext(key), fn) as Promise<T>;

const grants = (key: SeedUserKey) =>
  as<{ g: string[] }[]>(key, (tx) => queryRows(tx, sql`select app_permission_grants() as g`)).then(
    (rows) => rows[0]?.g ?? [],
  );

const visibleReports = (key: SeedUserKey) =>
  as<{ text: string }[]>(key, (tx) => tx.select({ text: reports.text }).from(reports)).then((rows) =>
    rows.map((r) => r.text).sort(),
  );

beforeAll(async () => {
  t = await createTestDatabase();
  for (const [key, text] of [
    ["aWorker2", "Meldung A"],
    ["bWorker1", "Meldung B"],
  ] as const) {
    const ctx = seedContext(key);
    await t.app.withTenant(ctx, (tx) =>
      tx
        .insert(reports)
        .values({
          tenantId: ctx.tenantId,
          createdBy: ctx.userId,
          kind: "defect",
          text,
          idempotencyKey: randomUUID(),
        }),
    );
  }
});
beforeEach(async () => {
  await t.owner.delete(userPermissions);
  await t.owner.delete(rolePermissions);
});
afterAll(async () => {
  await t?.close();
});

describe("Freischaltungen pflegen", () => {
  it("nur Admin legt an und löscht, nur im eigenen Betrieb", async () => {
    const add = (key: SeedUserKey, tenantId = A) =>
      as(key, (tx) =>
        tx.insert(rolePermissions).values({ tenantId, roleKey: "worker", permission: "reports.view" }),
      );
    for (const key of ["aOffice", "aManagement", "aWorker1"] as const) await expectDbError(add(key), DENIED);
    await expectDbError(add("aAdmin", B), DENIED);
    await add("aAdmin");
    await expectDbError(
      as("aAdmin", (tx) =>
        tx
          .insert(userPermissions)
          .values({ tenantId: A, userId: SEED.users.bWorker1.id, permission: "reports.view" }),
      ),
      DENIED,
    );
    const deleted = await as<unknown[]>("aOffice", (tx) => tx.delete(rolePermissions).returning());
    expect(deleted).toHaveLength(0);
    const deletedByAdmin = await as<unknown[]>("aAdmin", (tx) => tx.delete(rolePermissions).returning());
    expect(deletedByAdmin).toHaveLength(1);
  });

  it("Obergrenze: nur freischaltbare Rechte und Rollen, auch für den Owner", async () => {
    await expectDbError(
      t.owner.insert(rolePermissions).values({ tenantId: A, roleKey: "worker", permission: "audit.view" }),
      DENIED,
    );
    await expectDbError(
      t.owner.insert(rolePermissions).values({ tenantId: A, roleKey: "office", permission: "reports.view" }),
      DENIED,
    );
    await expectDbError(
      t.owner
        .insert(userPermissions)
        .values({ tenantId: A, userId: SEED.users.aWorker1.id, permission: "users.manage" }),
      DENIED,
    );
  });

  it("Personen-Freischaltungen sieht nur die Person selbst und Admin", async () => {
    await t.owner
      .insert(userPermissions)
      .values({ tenantId: A, userId: SEED.users.aWorker1.id, permission: "license.review" });
    const count = (key: SeedUserKey) =>
      as<unknown[]>(key, (tx) => tx.select().from(userPermissions)).then((r) => r.length);
    expect(await count("aWorker1")).toBe(1);
    expect(await count("aAdmin")).toBe(1);
    expect(await count("aWorker2")).toBe(0);
    expect(await count("aOffice")).toBe(0);
    expect(await count("bAdmin")).toBe(0);
  });
});

describe("Wirkung in den Policies", () => {
  it("ohne Freischaltung sieht die Baustelle nur eigene Meldungen", async () => {
    expect(await visibleReports("aWorker1")).toEqual([]);
    expect(await grants("aWorker1")).toEqual([]);
  });

  it("Freischaltung für die Person: nur diese Person, nur eigener Betrieb", async () => {
    await t.owner
      .insert(userPermissions)
      .values({ tenantId: A, userId: SEED.users.aWorker1.id, permission: "reports.manage" });
    expect(await grants("aWorker1")).toEqual(["reports.manage", "reports.view"]);
    expect(await visibleReports("aWorker1")).toEqual(["Meldung A"]);
    expect(await visibleReports("aWorker2")).toEqual(["Meldung A"]);
    // Namen der Meldenden sind sichtbar, andere Betriebe nicht.
    const names = await as<{ id: string }[]>("aWorker1", (tx) => tx.select({ id: users.id }).from(users));
    expect(names.map((n) => n.id)).toContain(SEED.users.aWorker2.id);
    expect(names.map((n) => n.id)).not.toContain(SEED.users.bWorker1.id);
    // Erledigen ist erlaubt.
    const done = await as<unknown[]>("aWorker1", (tx) =>
      tx
        .update(reports)
        .set({ status: "done", doneAt: new Date() })
        .where(eq(reports.text, "Meldung A"))
        .returning(),
    );
    expect(done).toHaveLength(1);
    expect(await grants("aWorker2")).toEqual([]);
  });

  it("Freischaltung für die Rolle gilt für alle dieser Rolle im Betrieb", async () => {
    await t.owner
      .insert(rolePermissions)
      .values({ tenantId: A, roleKey: "worker", permission: "announcements.manage" });
    for (const key of ["aWorker1", "aWorker2"] as const) {
      expect(await grants(key)).toEqual(["announcements.manage"]);
    }
    expect(await grants("bWorker1")).toEqual([]);
    expect(await grants("aManagement")).toEqual([]);
    await as("aWorker1", (tx) =>
      tx.insert(announcements).values({ tenantId: A, title: "Test", body: "Text" }),
    );
    await expectDbError(
      as("bWorker1", (tx) => tx.insert(announcements).values({ tenantId: B, title: "Test", body: "Text" })),
      DENIED,
    );
  });

  it("Freischaltung wirkt nicht mehr nach Wechsel in eine andere Rolle", async () => {
    await t.owner
      .insert(userPermissions)
      .values({ tenantId: A, userId: SEED.users.aWorker1.id, permission: "reports.view" });
    // Kontext mit anderer Rolle (wie nach einem Rollenwechsel): Funktion gilt nur für management/worker.
    const ctx = { ...seedContext("aWorker1"), role: "office" as const };
    const rows = await t.app.withTenant(ctx, (tx) =>
      queryRows<{ g: string[] }>(tx, sql`select app_permission_grants() as g`),
    );
    expect(rows[0]?.g).toEqual([]);
  });
});
