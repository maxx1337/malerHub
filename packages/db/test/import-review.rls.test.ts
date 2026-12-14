import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { discardHeldRun, releaseHeldRun } from "../src/import-review";
import { auditLog, importRuns, importStagingRows } from "../src/schema";
import { createTestDatabase, expectDbError, SEED, seedContext, type TestDatabase } from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
let oldA: string;
let heldA: string;
let heldB: string;

async function run(tenantId: string, status: "complete" | "held" | "receiving", rowCount: number) {
  const [r] = await t.owner
    .insert(importRuns)
    .values({ tenantId, runId: randomUUID(), entity: "customers", chunksTotal: 1, rowCount, status })
    .returning({ id: importRuns.id });
  if (!r) throw new Error("kein Lauf");
  await t.owner
    .insert(importStagingRows)
    .values({ tenantId, importRunId: r.id, externalId: "K1", data: { externalId: "K1" } });
  return r.id;
}
const runsOf = async (tenantId: string) =>
  (
    await t.owner
      .select({ id: importRuns.id, status: importRuns.status })
      .from(importRuns)
      .where(eq(importRuns.tenantId, tenantId))
  ).sort((x, y) => x.status.localeCompare(y.status));

beforeAll(async () => {
  t = await createTestDatabase();
});
beforeEach(async () => {
  await t.owner.delete(importRuns);
  oldA = await run(A, "complete", 20);
  heldA = await run(A, "held", 5);
  heldB = await run(B, "held", 5);
});
afterAll(async () => {
  await t?.close();
});

describe("Zurückgehaltene Importläufe", () => {
  it("Admin gibt frei: alter Schnappschuss wird ersetzt, Audit ohne Inhalte", async () => {
    expect(await t.app.withTenant(seedContext("aAdmin"), (tx) => releaseHeldRun(tx, heldA))).toBe(true);
    expect(await runsOf(A)).toEqual([{ id: heldA, status: "complete" }]);
    const staged = await t.owner
      .select()
      .from(importStagingRows)
      .where(eq(importStagingRows.importRunId, oldA));
    expect(staged).toEqual([]);
    const [entry] = await t.owner
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "import_run"), eq(auditLog.entityId, heldA)));
    expect(entry?.details).toEqual({ status: "complete", replacedRuns: 1 });
    // Mandant B unberührt
    expect(await runsOf(B)).toEqual([{ id: heldB, status: "held" }]);
  });

  it("Admin verwirft: Lauf und Staging-Zeilen weg, alter Stand bleibt", async () => {
    expect(await t.app.withTenant(seedContext("aAdmin"), (tx) => discardHeldRun(tx, heldA))).toBe(true);
    expect(await runsOf(A)).toEqual([{ id: oldA, status: "complete" }]);
    const staged = await t.owner
      .select()
      .from(importStagingRows)
      .where(eq(importStagingRows.importRunId, heldA));
    expect(staged).toEqual([]);
  });

  it("fremder Mandant: weder freigeben noch verwerfen", async () => {
    const ctx = seedContext("aAdmin");
    expect(await t.app.withTenant(ctx, (tx) => releaseHeldRun(tx, heldB))).toBe(false);
    expect(await t.app.withTenant(ctx, (tx) => discardHeldRun(tx, heldB))).toBe(false);
    expect(await runsOf(B)).toEqual([{ id: heldB, status: "held" }]);
  });

  it("nur Admin: Büro, Geschäftsführung, Worker ändern nichts", async () => {
    for (const who of ["aOffice", "aManagement", "aWorker1"] as const) {
      expect(await t.app.withTenant(seedContext(who), (tx) => releaseHeldRun(tx, heldA))).toBe(false);
      expect(await t.app.withTenant(seedContext(who), (tx) => discardHeldRun(tx, heldA))).toBe(false);
    }
    expect((await runsOf(A)).map((r) => r.status)).toEqual(["complete", "held"]);
  });

  it("nur held → complete; laufende Importe und andere Spalten bleiben tabu", async () => {
    const receiving = await run(A, "receiving", 1);
    const ctx = seedContext("aAdmin");
    expect(await t.app.withTenant(ctx, (tx) => releaseHeldRun(tx, receiving))).toBe(false);
    const gone = await t.app.withTenant(ctx, (tx) =>
      tx.delete(importRuns).where(eq(importRuns.id, receiving)).returning({ id: importRuns.id }),
    );
    expect(gone).toEqual([]);
    await expectDbError(
      t.app.withTenant(ctx, (tx) =>
        tx.update(importRuns).set({ status: "receiving" }).where(eq(importRuns.id, heldA)),
      ),
      /row-level security/,
    );
    await expectDbError(
      t.app.withTenant(ctx, (tx) =>
        tx.update(importRuns).set({ rowCount: 99 }).where(eq(importRuns.id, heldA)),
      ),
      /permission denied/,
    );
    await expectDbError(
      t.app.withTenant(ctx, (tx) => tx.select().from(importStagingRows)),
      /permission denied/,
    );
  });
});
