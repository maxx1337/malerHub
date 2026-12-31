import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { customers, importRuns, importStagingRows, sites } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const DENIED = /permission denied|row-level security/;

const visibleSites = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ externalId: sites.externalId }).from(sites))
    .then((rows) => rows.map((r) => r.externalId).sort());
const visibleCustomers = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ externalId: customers.externalId }).from(customers))
    .then((rows) => rows.map((r) => r.externalId).sort());

beforeAll(async () => {
  t = await createTestDatabase();
  // Eigene, übersichtliche Daten statt Seed.
  await t.owner.delete(sites);
  await t.owner.delete(customers);
  await t.owner.insert(customers).values([
    { tenantId: A, externalId: "A-K1", name: "Kunde A" },
    { tenantId: B, externalId: "B-K1", name: "Kunde B" },
  ]);
  await t.owner.insert(sites).values([
    { tenantId: A, externalId: "A-S1", number: "1", name: "Aktiv A" },
    { tenantId: A, externalId: "A-S2", number: "2", name: "Inaktiv A", active: false },
    { tenantId: B, externalId: "B-S1", number: "1", name: "Aktiv B" },
  ]);
});
afterAll(async () => {
  await t?.close();
});

describe("customers und sites", () => {
  it("Büro, Geschäftsführung und Admin sehen alle Baustellen und Kunden des eigenen Betriebs", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement"] as const) {
      expect(await visibleSites(key)).toEqual(["A-S1", "A-S2"]);
      expect(await visibleCustomers(key)).toEqual(["A-K1"]);
    }
    expect(await visibleSites("bOffice")).toEqual(["B-S1"]);
    expect(await visibleCustomers("bOffice")).toEqual(["B-K1"]);
  });

  it("Baustelle sieht nur aktive Baustellen und keine Kunden", async () => {
    expect(await visibleSites("aWorker1")).toEqual(["A-S1"]);
    expect(await visibleCustomers("aWorker1")).toEqual([]);
    expect(await visibleSites("bWorker1")).toEqual(["B-S1"]);
  });

  it("App darf nichts schreiben – auch Admin nicht (Quelle ist WinWorker)", async () => {
    const ctx = seedContext("aAdmin");
    await expectDbError(
      t.app.withTenant(ctx, (tx) =>
        tx.insert(sites).values({ tenantId: A, externalId: "X", number: "X", name: "X" }),
      ),
      DENIED,
    );
    await expectDbError(
      t.app.withTenant(ctx, (tx) => tx.update(sites).set({ name: "geändert" })),
      DENIED,
    );
    await expectDbError(
      t.app.withTenant(ctx, (tx) => tx.delete(customers)),
      DENIED,
    );
  });

  it("Job-Dienst: nur im eigenen Betrieb, schreibt nicht in fremde, löscht keine Baustellen", async () => {
    const seen = await t.jobs.withTenant(A, (tx) => tx.select({ externalId: sites.externalId }).from(sites));
    expect(seen.map((s) => s.externalId).sort()).toEqual(["A-S1", "A-S2"]);
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.insert(customers).values({ tenantId: B, externalId: "X", name: "X" })),
      DENIED,
    );
    const updated = await t.jobs.withTenant(A, (tx) =>
      tx.update(customers).set({ name: "geändert" }).where(eq(customers.tenantId, B)).returning(),
    );
    expect(updated).toEqual([]);
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.delete(sites)),
      DENIED,
    );
    // Kunden löschen (fehlen im WinWorker-Stand): nur im eigenen Betrieb.
    const deleted = await t.jobs.withTenant(A, (tx) =>
      tx.delete(customers).where(eq(customers.tenantId, B)).returning({ id: customers.id }),
    );
    expect(deleted).toEqual([]);
    expect(await visibleCustomers("bOffice")).toEqual(["B-K1"]);
  });

  it("Job-Dienst liest Staging nur von vollständigen Läufen des eigenen Betriebs", async () => {
    const add = async (tenantId: string, status: "complete" | "held" | "receiving", externalId: string) => {
      const [run] = await t.owner
        .insert(importRuns)
        .values({ tenantId, runId: randomUUID(), entity: "sites", chunksTotal: 1, status })
        .returning({ id: importRuns.id });
      if (!run) throw new Error("kein Lauf");
      await t.owner
        .insert(importStagingRows)
        .values({ tenantId, importRunId: run.id, externalId, data: { externalId } });
    };
    await add(A, "complete", "fertig");
    await add(A, "held", "zurueckgehalten");
    await add(A, "receiving", "unvollstaendig");
    await add(B, "complete", "fremd");

    const rows = await t.jobs.withTenant(A, (tx) =>
      tx.select({ externalId: importStagingRows.externalId }).from(importStagingRows),
    );
    expect(rows.map((r) => r.externalId)).toEqual(["fertig"]);
    const runs = await t.jobs.withTenant(A, (tx) =>
      tx.select({ status: importRuns.status }).from(importRuns),
    );
    // Zurückgehaltene sieht der Job nur für den Hinweis an Admins, Freigeben und Übernehmen bleiben gesperrt.
    expect(runs.map((r) => r.status).sort()).toEqual(["complete", "held"]);
    const held = eq(importRuns.status, "held");
    const marked = await t.jobs.withTenant(A, (tx) =>
      tx.update(importRuns).set({ heldNotifiedAt: new Date() }).where(held).returning({ id: importRuns.id }),
    );
    expect(marked).toHaveLength(1);
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.update(importRuns).set({ appliedAt: new Date() }).where(held)),
      /row-level security/,
    );
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.update(importRuns).set({ status: "complete" }).where(held)),
      /permission denied/,
    );
    expect(
      await t.jobs.withTenant(B, (tx) => tx.select({ id: importRuns.id }).from(importRuns).where(held)),
    ).toEqual([]);
  });
});
