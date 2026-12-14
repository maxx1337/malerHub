import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLog, operators, tenantDomains } from "../src/schema";
import { tenantAppUrl } from "../src/tenant-url";
import { createTestDatabase, expectDbError, SEED, seedContext, type TestDatabase } from "../src/testing";

let t: TestDatabase;
let operatorId: string;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const APP_URL = "https://app.malerhub.test";

beforeAll(async () => {
  t = await createTestDatabase();
  const [op] = await t.owner
    .insert(operators)
    .values({ displayName: "Otto Betreiber" })
    .returning({ id: operators.id });
  operatorId = op?.id ?? "";
});
afterAll(async () => {
  await t?.close();
});

describe("Eigene Adresse (Betreiber)", () => {
  it("eintragen, bestätigen, ändern setzt Bestätigung zurück, mit Audit", async () => {
    expect(
      await t.operator.setDomain(operatorId, A, { hostname: "app.a.test", verificationToken: "t1" }),
    ).toBe(true);
    expect((await t.operator.tenantDetails(operatorId, A)).domain).toMatchObject({
      hostname: "app.a.test",
      verificationToken: "t1",
      verifiedAt: null,
    });
    expect(await t.operator.markDomainVerified(operatorId, A, "falsch.test")).toBe(false);
    expect(await t.operator.markDomainVerified(operatorId, A, "app.a.test")).toBe(true);
    expect((await t.operator.tenantDetails(operatorId, A)).domain?.verifiedAt).toBeInstanceOf(Date);
    // Dieselbe Adresse erneut: Bestätigung und TXT-Wert bleiben.
    await t.operator.setDomain(operatorId, A, { hostname: "app.a.test", verificationToken: "anders" });
    expect((await t.operator.tenantDetails(operatorId, A)).domain).toMatchObject({ verificationToken: "t1" });
    expect((await t.operator.tenantDetails(operatorId, A)).domain?.verifiedAt).toBeInstanceOf(Date);

    await t.operator.setDomain(operatorId, A, { hostname: "neu.a.test", verificationToken: "t2" });
    expect((await t.operator.tenantDetails(operatorId, A)).domain).toMatchObject({
      hostname: "neu.a.test",
      verifiedAt: null,
    });
    const entries = await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "tenant_domain"));
    expect(entries.length).toBe(3);
    expect(entries.every((e) => e.tenantId === A && e.actorUserId === null)).toBe(true);
  });

  it("Hostname eines anderen Betriebs ist vergeben, ohne ihn zu verändern", async () => {
    expect(
      await t.operator.setDomain(operatorId, B, { hostname: "neu.a.test", verificationToken: "x" }),
    ).toBe(false);
    expect((await t.operator.tenantDetails(operatorId, B)).domain).toBeNull();
    expect((await t.operator.tenantDetails(operatorId, A)).domain?.hostname).toBe("neu.a.test");
  });

  it("Betreiber sieht und ändert nur im gewählten Betrieb", async () => {
    await t.operator.setDomain(operatorId, B, { hostname: "app.b.test", verificationToken: "b" });
    await t.owner.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('role', 'operator_service', true),
                   set_config('app.tenant_id', ${A}, true),
                   set_config('app.user_id', ${operatorId}, true)`,
      );
      expect((await tx.select().from(tenantDomains)).map((r) => r.tenantId)).toEqual([A]);
      const changed = await tx
        .update(tenantDomains)
        .set({ verifiedAt: sql`now()` })
        .where(eq(tenantDomains.tenantId, B))
        .returning();
      expect(changed).toEqual([]);
    });
    expect(await t.operator.removeDomain(operatorId, B)).toBe(true);
    expect(await t.operator.removeDomain(operatorId, B)).toBe(false);
  });
});

describe("Eigene Adresse (App, Jobs)", () => {
  it("App liest nur die eigene Adresse, ohne Prüfwert, und darf nichts ändern", async () => {
    await t.owner.update(tenantDomains).set({ verifiedAt: sql`now()` }).where(eq(tenantDomains.tenantId, A));
    await t.owner
      .insert(tenantDomains)
      .values({ tenantId: B, hostname: "app.b.test", verificationToken: "b" });
    const rows = await t.app.withTenant(seedContext("bWorker1"), (tx) =>
      tx.select({ tenantId: tenantDomains.tenantId }).from(tenantDomains),
    );
    expect(rows).toEqual([{ tenantId: B }]);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx.select({ token: tenantDomains.verificationToken }).from(tenantDomains),
      ),
      /permission denied/,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx.update(tenantDomains).set({ hostname: "x.test" }).where(eq(tenantDomains.tenantId, A)),
      ),
      /permission denied/,
    );
  });

  it("Links: bestätigte eigene Adresse, sonst APP_URL", async () => {
    expect(await t.app.withTenant(seedContext("aOffice"), (tx) => tenantAppUrl(tx, A, APP_URL))).toBe(
      "https://neu.a.test",
    );
    // B ist nicht bestätigt.
    expect(await t.jobs.withTenant(B, (tx) => tenantAppUrl(tx, B, APP_URL))).toBe(APP_URL);
    // Fremder Betrieb unsichtbar, auch für Jobs.
    expect(await t.jobs.withTenant(B, (tx) => tenantAppUrl(tx, A, APP_URL))).toBe(APP_URL);
  });
});
