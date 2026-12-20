import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import { importRuns } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listImportRuns, reviewHeldRun } from "./imports";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const admin = seedContext("aAdmin");

async function run(tenantId: string, status: "complete" | "held" | "receiving") {
  const [r] = await t.owner
    .insert(importRuns)
    .values({ tenantId, runId: randomUUID(), entity: "sites", chunksTotal: 1, rowCount: 3, status })
    .returning({ id: importRuns.id });
  if (!r) throw new Error("kein Lauf");
  return r.id;
}

beforeAll(async () => {
  t = await createTestDatabase();
});
beforeEach(async () => {
  await t.owner.delete(importRuns);
});
afterAll(async () => {
  await t?.close();
});

describe("WinWorker-Importe", () => {
  it("Admin sieht abgeschlossene und zurückgehaltene Läufe des eigenen Betriebs, keine laufenden", async () => {
    const complete = await run(A, "complete");
    const held = await run(A, "held");
    await run(A, "receiving");
    await run(B, "held");
    const runs = await listImportRuns(t.app, admin);
    expect(runs.map((r) => r.id).sort()).toEqual([complete, held].sort());
    expect(runs[0]).toMatchObject({ entity: "sites", rowCount: 3 });
  });

  it("nur Admin: Büro, Geschäftsführung und Baustelle werden abgewiesen", async () => {
    const held = await run(A, "held");
    for (const key of ["aOffice", "aManagement", "aWorker1"] as const) {
      await expect(listImportRuns(t.app, seedContext(key))).rejects.toThrow(ForbiddenError);
      await expect(reviewHeldRun(t.app, seedContext(key), held, "discard")).rejects.toThrow(ForbiddenError);
    }
  });

  it("freigeben und verwerfen; zweites Mal und fremder Betrieb liefern `false`", async () => {
    const release = await run(A, "held");
    expect(await reviewHeldRun(t.app, admin, release, "release")).toBe(true);
    expect(await reviewHeldRun(t.app, admin, release, "release")).toBe(false);
    const [row] = await t.owner.select().from(importRuns).where(eq(importRuns.id, release));
    expect(row?.status).toBe("complete");

    const discard = await run(A, "held");
    expect(await reviewHeldRun(t.app, admin, discard, "discard")).toBe(true);
    expect(await t.owner.select().from(importRuns).where(eq(importRuns.id, discard))).toEqual([]);

    const foreign = await run(B, "held");
    expect(await reviewHeldRun(t.app, admin, foreign, "discard")).toBe(false);
    expect(await t.owner.select().from(importRuns).where(eq(importRuns.id, foreign))).toHaveLength(1);
  });
});
