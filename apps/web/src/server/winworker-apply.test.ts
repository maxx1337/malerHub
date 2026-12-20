import { randomUUID } from "node:crypto";
import {
  customers,
  employees,
  importRuns,
  importStagingRows,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
} from "@malerhub/db";
import { createTestDatabase, SEED, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runWinworkerApply } from "./winworker-apply";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;

type Entity =
  "customers" | "sites" | "employees" | "assignments" | "siteContacts" | "siteItems" | "siteMaterials";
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
    .select({ externalId: customers.externalId, name: customers.name })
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
  await t.owner.delete(employees);
  await t.owner.delete(siteAssignments);
  await t.owner.delete(siteContacts);
  await t.owner.delete(siteItems);
  await t.owner.delete(siteMaterials);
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
      deleted: 0,
      invalid: 1,
      failed: [],
      failedTenants: 0,
    });
    expect(await customersOf(A)).toEqual([
      { externalId: "K1", name: "Kunde Eins" },
      { externalId: "K2", name: "Kunde Zwei" },
    ]);
    expect(await sitesOf(A)).toEqual([
      { externalId: "S1", name: "Baustelle S1", active: true, city: "Musterstadt" },
      { externalId: "S2", name: "Baustelle S2", active: true, city: null },
    ]);
    expect(await customersOf(B)).toEqual([{ externalId: "K1", name: "Kunde in B" }]);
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

  it("taucht eine Baustelle wieder auf, wird sie wieder aktiv", async () => {
    await snapshot(A, "sites", [site("S1")]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "sites", [site("S2")]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "sites", [site("S1"), site("S2")]);
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ changed: 1, deactivated: 0 });
    expect((await sitesOf(A)).map((s) => [s.externalId, s.active])).toEqual([
      ["S1", true],
      ["S2", true],
    ]);
  });

  it("Kunden ohne aktive Baustelle (fehlen im Stand) werden gelöscht, nicht aufbewahrt", async () => {
    await snapshot(A, "customers", [
      { externalId: "K1", name: "Kunde Eins" },
      { externalId: "K2", name: "Erika Mustermann" },
    ]);
    await snapshot(B, "customers", [{ externalId: "K2", name: "Kunde in B" }]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "customers", [{ externalId: "K1", name: "Kunde Eins" }]);

    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 1, changed: 0, deleted: 1 });
    expect(await customersOf(A)).toEqual([{ externalId: "K1", name: "Kunde Eins" }]);
    expect(await customersOf(B)).toEqual([{ externalId: "K2", name: "Kunde in B" }]);
  });

  it("neuer Import während der Übernahme: alter Lauf wird erst danach gelöscht, nichts wird massenhaft inaktiv", async () => {
    const run = await snapshot(A, "sites", [site("S1"), site("S2")]);
    let deleting: Promise<unknown> | undefined;
    const summary = await runWinworkerApply(t.jobs, {
      beforeRemoveMissing: async (entity) => {
        if (entity !== "sites") return;
        // Wie receiveChunk bei einem neuen vollständigen Lauf: alten Lauf samt Staging-Zeilen löschen.
        deleting = t.owner.delete(importRuns).where(eq(importRuns.id, run));
        // Ohne Sperre wäre das Löschen hier (echtes Postgres, zweite Verbindung) längst durch.
        await new Promise((resolve) => setTimeout(resolve, 300));
      },
    });
    await deleting;
    expect(summary).toMatchObject({ runs: 1, deactivated: 0, failed: [] });
    expect((await sitesOf(A)).map((s) => [s.externalId, s.active])).toEqual([
      ["S1", true],
      ["S2", true],
    ]);
  });

  it("ein Fehler in einem Betrieb hält die anderen nicht auf und wird ohne Inhalte gezählt", async () => {
    await snapshot(A, "customers", [{ externalId: "K1", name: "Kunde Eins" }]);
    await snapshot(B, "customers", [{ externalId: "K1", name: "Kunde in B" }]);
    const jobs = {
      activeTenants: async () => [A, B],
      allTenants: async () => [A, B],
      withTenant: <T>(tenantId: string, fn: Parameters<typeof t.jobs.withTenant<T>>[1]) =>
        tenantId === A ? Promise.reject(new TypeError("kaputt")) : t.jobs.withTenant(tenantId, fn),
    };
    expect(await runWinworkerApply(jobs)).toMatchObject({
      runs: 1,
      changed: 1,
      // Eine Fehlermeldung je Entität (7) desselben Betriebs: ein betroffener Betrieb (für den Alarm).
      failed: Array.from({ length: 7 }, () => "TypeError"),
      failedTenants: 1,
    });
    expect(await customersOf(B)).toEqual([{ externalId: "K1", name: "Kunde in B" }]);
    expect(await customersOf(A)).toEqual([]);
  });

  it("zurückgehaltener Stand wird nicht übernommen", async () => {
    await snapshot(A, "sites", [site("S1"), site("S2")]);
    await runWinworkerApply(t.jobs);
    await snapshot(A, "sites", [site("S1")], "held");

    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 0, deactivated: 0 });
    expect((await sitesOf(A)).map((s) => s.active)).toEqual([true, true]);
  });
});

const assignment = (externalId: string, over: Record<string, unknown> = {}) => ({
  externalId,
  siteExternalId: "S1",
  employeeExternalId: "M1",
  startDate: "2026-12-21",
  endDate: "2026-12-21",
  ...over,
});
const item = (externalId: string, over: Record<string, unknown> = {}) => ({
  externalId,
  siteExternalId: "S1",
  position: "01.1",
  title: "Vorbereitung",
  shortText: "Wand spachteln",
  quantity: 12.5,
  unit: "m²",
  sortOrder: 0,
  ...over,
});
const assignmentsOf = (tenantId: string) =>
  t.owner
    .select({ externalId: siteAssignments.externalId, employee: siteAssignments.employeeExternalId })
    .from(siteAssignments)
    .where(eq(siteAssignments.tenantId, tenantId))
    .orderBy(siteAssignments.externalId);

describe("WinWorker-Übernahme: Mitarbeitende, Einteilung, Leistungen, Material (Vertrag v1.1)", () => {
  it("übernimmt alle neuen Entitäten je Betrieb, zählt ungültige Zeilen und ändert beim zweiten Mal nichts", async () => {
    await snapshot(A, "employees", [
      { externalId: "M1", personnelNumber: "7", firstName: "Kim", lastName: "Muster", active: true },
      { externalId: "M2", personnelNumber: null, firstName: "Lee", lastName: "Probe", active: true },
    ]);
    await snapshot(A, "assignments", [assignment("E1"), assignment("E2", { employeeExternalId: "M2" })]);
    await snapshot(A, "siteContacts", [
      { externalId: "S1:5", siteExternalId: "S1", name: "Pat Beispiel", phone: null },
      { externalId: "S1:6", name: "ohne Baustelle" },
    ]);
    await snapshot(A, "siteItems", [
      item("L1"),
      item("L2", { position: "01.2", quantity: null, sortOrder: 1 }),
    ]);
    await snapshot(A, "siteMaterials", [
      {
        externalId: "S1:A1:Eimer",
        siteExternalId: "S1",
        materialExternalId: "A1",
        name: "Farbe",
        quantity: 3,
        unit: "Eimer",
      },
    ]);
    await snapshot(B, "assignments", [assignment("E1", { employeeExternalId: "M9" })]);

    expect(await runWinworkerApply(t.jobs)).toMatchObject({
      runs: 6,
      changed: 9,
      invalid: 1,
      failed: [],
      failedTenants: 0,
    });
    expect(await assignmentsOf(A)).toEqual([
      { externalId: "E1", employee: "M1" },
      { externalId: "E2", employee: "M2" },
    ]);
    expect(await assignmentsOf(B)).toEqual([{ externalId: "E1", employee: "M9" }]);
    const items = await t.owner
      .select({ e: siteItems.externalId, q: siteItems.quantity, u: siteItems.unit })
      .from(siteItems)
      .orderBy(siteItems.externalId);
    expect(items).toEqual([
      { e: "L1", q: "12.500", u: "m²" },
      { e: "L2", q: null, u: "m²" },
    ]);
    expect((await t.owner.select().from(employees)).map((e) => e.lastName).sort()).toEqual([
      "Muster",
      "Probe",
    ]);
    expect((await t.owner.select().from(siteContacts)).map((c) => c.externalId)).toEqual(["S1:5"]);
    expect((await t.owner.select().from(siteMaterials)).map((m) => m.name)).toEqual(["Farbe"]);

    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 0, changed: 0, deleted: 0 });
  });

  it("neuer Stand ersetzt den alten: Geändertes wird aktualisiert, Fehlendes gelöscht, leerer Stand leert", async () => {
    await snapshot(A, "assignments", [assignment("E1"), assignment("E2"), assignment("E3")]);
    await snapshot(A, "siteItems", [item("L1"), item("L2")]);
    await runWinworkerApply(t.jobs);

    await snapshot(A, "assignments", [assignment("E1", { employeeExternalId: "M5" }), assignment("E2")]);
    await snapshot(A, "siteItems", []);
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 2, changed: 1, deleted: 3 });
    expect(await assignmentsOf(A)).toEqual([
      { externalId: "E1", employee: "M5" },
      { externalId: "E2", employee: "M1" },
    ]);
    expect(await t.owner.select().from(siteItems)).toEqual([]);
  });

  it("Lauf eines alten Sync-Dienstes ohne die neuen Entitäten lässt deren Stand unverändert", async () => {
    await snapshot(A, "assignments", [assignment("E1")]);
    await snapshot(A, "siteItems", [item("L1")]);
    await snapshot(A, "siteContacts", [
      { externalId: "S1:5", siteExternalId: "S1", name: "Pat", phone: null },
    ]);
    await runWinworkerApply(t.jobs);

    // Nur Kunden und Baustellen (und Mitarbeitende) im neuen Lauf, wie bei einem Sync-Dienst vor v1.1.
    await snapshot(A, "customers", [{ externalId: "K1", name: "Kunde Eins" }]);
    await snapshot(A, "sites", [site("S1")]);
    await snapshot(A, "employees", [
      { externalId: "M1", personnelNumber: null, firstName: "Kim", lastName: "Muster", active: true },
    ]);
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 3, deleted: 0, failed: [] });
    expect(await assignmentsOf(A)).toEqual([{ externalId: "E1", employee: "M1" }]);
    expect(await t.owner.select().from(siteItems)).toHaveLength(1);
    expect(await t.owner.select().from(siteContacts)).toHaveLength(1);
  });

  it("zurückgehaltene Läufe der neuen Entitäten werden nicht übernommen", async () => {
    await snapshot(A, "assignments", [assignment("E1")], "held");
    expect(await runWinworkerApply(t.jobs)).toMatchObject({ runs: 0, changed: 0 });
    expect(await assignmentsOf(A)).toEqual([]);
  });
});
