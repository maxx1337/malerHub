import { DEMO_CUSTOMERS, demoAssignments, demoSites } from "@malerhub/shared/demo-data";
import { and, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DemoSummary, demoEmail, loadDemo } from "../src/demo";
import {
  announcements,
  customers,
  employeeLinks,
  importRuns,
  licenseCheckPhotos,
  licenseChecks,
  licenseDrivers,
  reports,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
  trainingAssignments,
  trainingQuestions,
  trainingRecords,
  trainingTopics,
  users,
} from "../src/schema";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "../src/testing";

const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
// 23:30 UTC ist in Berlin schon der 17.12.
const NOW = new Date("2026-12-16T23:30:00Z");

let t: TestDatabase;
let first: DemoSummary;
const stored = new Map<string, Uint8Array>();

const countIn = async (
  table: typeof reports | typeof announcements | typeof licenseChecks,
  tenantId: string,
) => (await t.owner.select({ id: table.id }).from(table).where(eq(table.tenantId, tenantId))).length;

beforeAll(async () => {
  t = await createTestDatabase();
  first = await loadDemo(t.owner, {
    now: NOW,
    putPhoto: async (key, data) => {
      stored.set(key, data);
    },
  });
});
afterAll(async () => t?.close());

describe("Demo-Daten", () => {
  it("füllt Betrieb A mit Personen, Meldungen und Fotos", () => {
    expect(first.users).toBe(15);
    expect(first.reports).toBe(11);
    expect(first.photos).toBe(6);
  });

  it("ist idempotent: ein zweiter Lauf legt nichts an und ändert nichts", async () => {
    const before = await t.owner.select().from(reports).where(eq(reports.tenantId, A));
    const again = await loadDemo(t.owner, { now: new Date(NOW.getTime() + 86_400_000) });
    expect(again).toEqual({ users: 0, reports: 0, photos: 0 });
    expect(await t.owner.select().from(reports).where(eq(reports.tenantId, A))).toEqual(before);
    expect((await t.owner.select().from(importRuns).where(eq(importRuns.tenantId, A))).length).toBe(4);
  });

  it("lässt Betrieb B unverändert", async () => {
    expect(await countIn(reports, B)).toBe(0);
    expect(await countIn(announcements, B)).toBe(0);
    expect(await countIn(licenseChecks, B)).toBe(0);
    expect((await t.owner.select().from(users).where(eq(users.tenantId, B))).length).toBe(4);
  });

  it("legt Stammdaten wie der Mock-Sync an (Termine relativ zu heute)", async () => {
    const siteRows = await t.owner
      .select({ externalId: sites.externalId, startDate: sites.startDate, active: sites.active })
      .from(sites)
      .where(eq(sites.tenantId, A));
    for (const s of demoSites("2026-12-17")) {
      expect(siteRows).toContainEqual({ externalId: s.externalId, startDate: s.startDate, active: s.active });
    }
    const customerIds = (await t.owner.select().from(customers).where(eq(customers.tenantId, A))).map(
      (c) => c.externalId,
    );
    expect(customerIds).toEqual(expect.arrayContaining(DEMO_CUSTOMERS.map((c) => c.externalId)));
  });

  it("legt Zuordnung, Einteilung, Ansprechpartner, Leistungen und Material an", async () => {
    expect((await t.owner.select().from(employeeLinks).where(eq(employeeLinks.tenantId, A))).length).toBe(15);
    const assigned = await t.owner.select().from(siteAssignments).where(eq(siteAssignments.tenantId, A));
    // Ein späterer Lauf (Idempotenztest) ergänzt weitere Tage, daher „enthält“.
    const ids = assigned.map((a) => a.externalId);
    const expected = demoAssignments("2026-12-17").map((a) => a.externalId);
    expect(expected.length).toBeGreaterThan(0);
    expect(ids).toEqual(expect.arrayContaining(expected));
    expect((await t.owner.select().from(siteContacts)).length).toBeGreaterThan(0);
    expect((await t.owner.select().from(siteItems)).length).toBeGreaterThan(0);
    expect((await t.owner.select().from(siteMaterials)).length).toBeGreaterThan(0);
  });

  it("Baustelle sieht nur eigene Meldungen, das Büro alle", async () => {
    const own = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx.select({ createdBy: reports.createdBy }).from(reports),
    );
    expect(own.length).toBe(2);
    expect(own.every((r) => r.createdBy === SEED.users.aWorker1.id)).toBe(true);
    const all = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx.select({ id: reports.id }).from(reports),
    );
    expect(all.length).toBe(11);
  });

  it("speichert Fotos unter den Schlüsseln der App und verweist darauf", async () => {
    const reportKeys = await t.owner
      .select({ key: reports.photoKey })
      .from(reports)
      .where(and(eq(reports.tenantId, A), isNotNull(reports.photoKey)));
    const licenseKeys = await t.owner.select({ key: licenseCheckPhotos.storageKey }).from(licenseCheckPhotos);
    const keys = [...reportKeys.map((r) => r.key), ...licenseKeys.map((r) => r.key)];
    expect(keys.sort()).toEqual([...stored.keys()].sort());
    expect(keys.every((k) => k?.startsWith(`reports/${A}/`) || k?.startsWith(`license-check/${A}/`))).toBe(
      true,
    );
    // JPEG-Kennung
    for (const data of stored.values()) expect([...data.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("deckt die Zustände der Führerscheinkontrolle ab", async () => {
    const checks = await t.owner.select().from(licenseChecks).where(eq(licenseChecks.tenantId, A));
    expect(checks.filter((c) => c.status === "approved").length).toBe(5);
    expect(checks.some((c) => c.escalatedAt !== null && c.status === "open")).toBe(true);
    expect(checks.some((c) => c.rejectionReason !== null)).toBe(true);
    expect(checks.some((c) => c.licenseExpiresOn === "2027-01-06")).toBe(true);
    const drivers = await t.owner.select().from(licenseDrivers).where(eq(licenseDrivers.tenantId, A));
    expect(drivers.length).toBe(10);
    // Das Büro fährt selbst: eigener Stand oben auf der Seite (Issue #88).
    expect(drivers.some((d) => d.userId === SEED.users.aOffice.id)).toBe(true);
  });

  it("deckt die Zustände der Sicherheitsunterweisung ab", async () => {
    const records = await t.owner.select().from(trainingRecords).where(eq(trainingRecords.tenantId, A));
    expect(records.filter((r) => r.signedAt === null).length).toBe(2);
    expect(records.filter((r) => r.signedAt !== null).length).toBe(3);
    expect(records.some((r) => r.paperRequired && r.paperFiledOn === null)).toBe(true);
    const assigned = await t.owner.select().from(trainingAssignments);
    expect(assigned.length).toBe(8);
    expect(assigned.every((a) => a.tenantId === A && a.notifiedFor === a.dueOn)).toBe(true);
    expect((await t.owner.select().from(trainingTopics)).length).toBe(3);
    expect((await t.owner.select().from(trainingQuestions)).length).toBe(1);
  });

  it("enthält einen zurückgehaltenen Importlauf zum Prüfen", async () => {
    const runs = await t.owner.select().from(importRuns).where(eq(importRuns.tenantId, A));
    expect(runs.filter((r) => r.status === "held").map((r) => r.entity)).toEqual(["employees"]);
    expect(
      runs
        .filter((r) => r.appliedAt !== null)
        .map((r) => r.entity)
        .sort(),
    ).toEqual(["customers", "sites"]);
  });

  it("bildet E-Mail-Adressen ohne Umlaute", () => {
    expect(demoEmail("Sven", "Krüger")).toBe("sven.krueger@example.test");
  });
});
