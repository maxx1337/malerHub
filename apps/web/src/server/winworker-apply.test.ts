import { randomUUID } from "node:crypto";
import { customers, importRuns, importStagingRows, sites } from "@malerhub/db";
import { createTestDatabase, SEED, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runWinworkerApply } from "./winworker-apply";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;

type Entity = "customers" | "sites";
let completedOffset = 0;

/** Legt einen Lauf samt Staging-Zeilen an, wie ihn die Import-API hinterlässt. */
async function snapshot(
  tenantId: string,
  entity: Entity,
  rows: Record<string, unknown>[],
  status: "complete" | "held" = "complete",
) {
  completedOffset += 1;
  const [run] = await t.owner
    .insert(importRuns)
    .values({
      tenantId,
      runId: randomUUID(),
      entity,
      chunksTotal: 1,
      receivedChunks: [0],
      rowCount: rows.length,
      status,
      completedAt: new Date(Date.now() + completedOffset * 1000),
    })
    .returning({ id: importRuns.id });
  if (!run) throw new Error("kein Lauf");
  if (rows.length > 0) {
    await t.owner
      .insert(importStagingRows)
      .values(
        rows.map((data) => ({ tenantId, importRunId: run.id, externalId: String(data.externalId), data })),
      );
  }
  return run.id;
}

const site = (externalId: string, over: Record<string, unknown> = {}) => ({
  externalId,
  number: `A-${externalId}`,
  name: `Baustelle ${externalId}`,
  street: "Musterweg 1",
  postalCode: "12345",
  city: "Musterstadt",
  customerExternalId: "K1",
  active: true,
  startDate: "2026-12-01",
  endDate: null,
  ...over,
});

const customersOf = (tenantId: string) =>
  t.owner
    .select({ externalId: customers.externalId, name: customers.name, active: customers.active })
    .from(customers)
    .where(eq(customers.tenantId, tenantId))
    .orderBy(customers.externalId);
const sitesOf = (tenantId: string) =>
  t.owner
    .select({ externalId: sites.externalId, name: sites.name, active: sites.active, city: sites.city })
    .from(sites)
    .where(eq(sites.tenantId, tenantId))
    .orderBy(sites.externalId);

beforeAll(async () => {
  t = await createTestDatabase();
});
beforeEach(async () => {
  await t.owner.delete(importRuns);
  await t.owner.delete(customers);
  await t.owner.delete(sites);
});
afterAll(async () => {
  await t?.close();
});

describe("WinWorker-Übernahme", () => {
  it("übernimmt Kunden und Baustellen je Betrieb und vermerkt den Lauf", async () => {
    const run = await snapshot(A, "customers", [
      { externalId: "K1", name: "Kunde Eins" },
      { externalId: "K2", name: "Kunde Zwei" },
      { externalId: "K3", unbekannt: true },
    ]);
    await snapshot(A, "sites", [site("S1"), site("S2", { city: null })]);
    await snapshot(B, "customers", [{ externalId: "K1", name: "Kunde in B" }]);

    expect(await runWinworkerApply(t.jobs)).toEqual({
      tenants: 2,
      runs: 3,
      changed: 5,
      deactivated: 0,
      invalid: 1,
    });
    expect(await customersOf(A)).toEqual([
      { externalId: "K1", name: "Kunde Eins", active: true },
      { externalId: "K2", name: "Kunde Zwei", active: true },
    ]);
    expect(await sitesOf(A)).toEqual([
      { externalId: "S1", name: "Baustelle S1", active: true, city: "Musterstadt" },
      { externalId: "S2", name: "Baustelle S2", active: true, city: null },
    ]);
    expect(await customersOf(B)).toEqual([{ externalId: "K1", name: "Kunde in B", active: true }]);
    const [applied] = await t.owner
      .select({ appliedAt: importRuns.appliedAt })
      .from(importRuns)
      .where(eq(importRuns.id, run));
    expect(applied?.appliedAt).toBeInstanceOf(Date);

    // Zweiter Lauf ohne neue Stände: nichts zu tun.
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 0, changed: 0, deactivated: 0 });
  });

  it("neuer Stand: ändert nur Abweichungen und setzt Fehlendes inaktiv statt zu löschen", async () => {
    await snapshot(A, "sites", [site("S1"), site("S2"), site("S3")]);
    await runWinworkerApply(t.jobs);
    const before = await t.owner
      .select({ externalId: sites.externalId, updatedAt: sites.updatedAt })
      .from(sites)
      .where(eq(sites.externalId, "S1"));

    await snapshot(A, "sites", [site("S1"), site("S2", { name: "Neuer Name" }), site("S4")]);
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 1, changed: 2, deactivated: 1 });
    expect(await sitesOf(A)).toEqual([
      { externalId: "S1", name: "Baustelle S1", active: true, city: "Musterstadt" },
      { externalId: "S2", name: "Neuer Name", active: true, city: "Musterstadt" },
      { externalId: "S3", name: "Baustelle S3", active: false, city: "Musterstadt" },
      { externalId: "S4", name: "Baustelle S4", active: true, city: "Musterstadt" },
    ]);
    const after = await t.owner
      .select({ externalId: sites.externalId, updatedAt: sites.updatedAt })
      .from(sites)
      .where(eq(sites.externalId, "S1"));
    expect(after).toEqual(before);
  });

  it("taucht ein Eintrag wieder auf, wird er wieder aktiv", async () => {
    await snapshot(A, "customers", [{ externalId: "K1", name: "Kunde Eins" }]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "customers", [{ externalId: "K2", name: "Kunde Zwei" }]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "customers", [
      { externalId: "K1", name: "Kunde Eins" },
      { externalId: "K2", name: "Kunde Zwei" },
    ]);
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ changed: 1, deactivated: 0 });
    expect(await customersOf(A)).toEqual([
      { externalId: "K1", name: "Kunde Eins", active: true },
      { externalId: "K2", name: "Kunde Zwei", active: true },
    ]);
  });

  it("zurückgehaltener Stand wird nicht übernommen", async () => {
    await snapshot(A, "sites", [site("S1"), site("S2")]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "sites", [site("S1")], "held");

    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 0, deactivated: 0 });
    expect((await sitesOf(A)).map((s) => s.active)).toEqual([true, true]);
  });
});
