import { randomUUID } from "node:crypto";
import { generateImportKey } from "@malerhub/shared/import-key";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ChunkInput, receiveChunk } from "../src/import-db";
import { importApiKeys, importRuns, importStagingRows, tenants, users } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  queryRows,
  SEED,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const keyA = generateImportKey();
const keyB = generateImportKey();
const keyRevoked = generateImportKey();

const rows = (n: number, prefix = "M") =>
  Array.from({ length: n }, (_, i) => ({
    externalId: `${prefix}${i}`,
    data: { externalId: `${prefix}${i}` },
  }));
const chunk = (overrides: Partial<ChunkInput> = {}): ChunkInput => ({
  runId: randomUUID(),
  entity: "employees",
  index: 0,
  total: 1,
  rows: rows(3),
  ...overrides,
});
const send = (keyHash: string, input: ChunkInput) =>
  t.import.withImportKey(keyHash, (tx, tenantId) => receiveChunk(tx, tenantId, input));
const runsOf = (tenantId: string) =>
  queryRows<{ status: string; row_count: number; entity: string }>(
    t.owner,
    sql`select status, row_count, entity from import_runs where tenant_id = ${tenantId} order by created_at`,
  );

beforeAll(async () => {
  t = await createTestDatabase();
  await t.owner.insert(importApiKeys).values([
    { tenantId: SEED.tenants.a.id, name: "Büro A", keyHash: keyA.keyHash, keyPrefix: keyA.keyPrefix },
    { tenantId: SEED.tenants.b.id, name: "Büro B", keyHash: keyB.keyHash, keyPrefix: keyB.keyPrefix },
    {
      tenantId: SEED.tenants.a.id,
      name: "Alt",
      keyHash: keyRevoked.keyHash,
      keyPrefix: keyRevoked.keyPrefix,
      revokedAt: new Date(),
    },
  ]);
});
afterAll(async () => {
  await t?.close();
});

describe("API-Schlüssel", () => {
  it("Format und Hash", () => {
    expect(keyA.key).toMatch(/^mh_imp_[A-Za-z0-9_-]{43}$/);
    expect(keyA.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyA.key.startsWith(keyA.keyPrefix)).toBe(true);
  });

  it("unbekannte und widerrufene Schlüssel öffnen keinen Mandanten", async () => {
    expect(await send(generateImportKey().keyHash, chunk())).toBeNull();
    expect(await send(keyRevoked.keyHash, chunk())).toBeNull();
  });

  it("gesperrter Betrieb kann nicht importieren", async () => {
    await t.owner.update(tenants).set({ status: "suspended" }).where(eq(tenants.id, SEED.tenants.b.id));
    try {
      expect(await send(keyB.keyHash, chunk())).toBeNull();
    } finally {
      await t.owner.update(tenants).set({ status: "active" }).where(eq(tenants.id, SEED.tenants.b.id));
    }
  });
});

describe("RLS import_service", () => {
  it("schreibt nur in den Mandanten des Schlüssels und sieht nur dessen Daten", async () => {
    await send(keyB.keyHash, chunk({ entity: "materials", rows: rows(2, "B") }));
    const seen = await t.import.withImportKey(keyA.keyHash, async (tx) => ({
      runs: await tx.select().from(importRuns),
      rows: await tx.select().from(importStagingRows),
      keys: await tx.select({ tenantId: importApiKeys.tenantId }).from(importApiKeys),
      tenants: await tx.select({ id: tenants.id }).from(tenants),
    }));
    expect(seen?.runs.every((r) => r.tenantId === SEED.tenants.a.id)).toBe(true);
    expect(seen?.rows.every((r) => r.tenantId === SEED.tenants.a.id)).toBe(true);
    expect(seen?.tenants).toEqual([{ id: SEED.tenants.a.id }]);
    // Nach dem Setzen des Mandanten nur noch dessen gültige Schlüssel.
    expect(seen?.keys).toEqual([{ tenantId: SEED.tenants.a.id }]);
  });

  it("Einfügen in fremden Mandanten scheitert", async () => {
    await expectDbError(
      t.import.withImportKey(keyA.keyHash, (tx) =>
        tx.insert(importRuns).values({
          tenantId: SEED.tenants.b.id,
          runId: randomUUID(),
          entity: "sites",
          chunksTotal: 1,
        }),
      ),
      /row-level security/,
    );
  });

  it("kein Zugriff auf fachliche Tabellen und Schlüsselnamen", async () => {
    await expectDbError(
      t.import.withImportKey(keyA.keyHash, (tx) => tx.select().from(users)),
      /permission denied/,
    );
    await expectDbError(
      t.import.withImportKey(keyA.keyHash, (tx) =>
        tx.select({ name: importApiKeys.name }).from(importApiKeys),
      ),
      /permission denied/,
    );
    await expectDbError(
      t.import.withImportKey(keyA.keyHash, (tx) =>
        tx
          .update(importApiKeys)
          .set({ revokedAt: new Date() })
          .where(eq(importApiKeys.keyHash, keyA.keyHash)),
      ),
      /permission denied/,
    );
  });
});

describe("RLS app_user", () => {
  it("Admin sieht Schlüssel des eigenen Betriebs ohne Hash und kann widerrufen", async () => {
    const list = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.select({ name: importApiKeys.name, tenantId: importApiKeys.tenantId }).from(importApiKeys),
    );
    expect(list.map((k) => k.name).sort()).toEqual(["Alt", "Büro A"]);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx.select({ h: importApiKeys.keyHash }).from(importApiKeys),
      ),
      /permission denied/,
    );
    const revoked = await t.app.withTenant(seedContext("bAdmin"), (tx) =>
      tx
        .update(importApiKeys)
        .set({ revokedAt: new Date() })
        .where(eq(importApiKeys.name, "Büro A"))
        .returning({ id: importApiKeys.id }),
    );
    expect(revoked).toEqual([]);
  });

  it("Admin kann einen widerrufenen Schlüssel nicht wieder aktivieren", async () => {
    const reactivated = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx
        .update(importApiKeys)
        .set({ revokedAt: null })
        .where(eq(importApiKeys.name, "Alt"))
        .returning({ id: importApiKeys.id }),
    );
    expect(reactivated).toEqual([]);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx.update(importApiKeys).set({ revokedAt: null }).where(eq(importApiKeys.name, "Büro A")),
      ),
      /row-level security/,
    );
  });

  it("Büro/Worker sehen keine Schlüssel; Worker keine Läufe", async () => {
    for (const who of ["aOffice", "aWorker1"] as const) {
      const keys = await t.app.withTenant(seedContext(who), (tx) =>
        tx.select({ id: importApiKeys.id }).from(importApiKeys),
      );
      expect(keys).toEqual([]);
    }
    const runs = await t.app.withTenant(seedContext("aWorker1"), (tx) => tx.select().from(importRuns));
    expect(runs).toEqual([]);
  });

  it("Büro sieht nur Läufe des eigenen Betriebs", async () => {
    await send(keyA.keyHash, chunk({ entity: "materials" }));
    const runs = await t.app.withTenant(seedContext("aOffice"), (tx) => tx.select().from(importRuns));
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((r) => r.tenantId === SEED.tenants.a.id)).toBe(true);
  });

  it("kein Zugriff auf Staging-Zeilen (Namen)", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select().from(importStagingRows)),
      /permission denied/,
    );
  });
});

describe("receiveChunk", () => {
  it("Blöcke sammeln, idempotent wiederholen, Konflikt bei anderer Blockanzahl", async () => {
    const runId = randomUUID();
    const base = { runId, entity: "sites" as const, total: 2 };
    expect(await send(keyA.keyHash, chunk({ ...base, index: 0, rows: rows(3, "S") }))).toMatchObject({
      kind: "ok",
      status: "receiving",
      receivedChunks: 1,
    });
    // Wiederholung desselben Blocks ändert nichts.
    expect(await send(keyA.keyHash, chunk({ ...base, index: 0, rows: rows(3, "S") }))).toMatchObject({
      status: "receiving",
      receivedChunks: 1,
    });
    expect(await send(keyA.keyHash, chunk({ ...base, total: 3, index: 1 }))).toEqual({ kind: "conflict" });
    expect(await send(keyA.keyHash, chunk({ ...base, index: 1, rows: rows(2, "T") }))).toMatchObject({
      status: "complete",
      receivedChunks: 2,
      totalChunks: 2,
    });
    const sites = (await runsOf(SEED.tenants.a.id)).filter((r) => r.entity === "sites");
    expect(sites).toEqual([{ status: "complete", row_count: 5, entity: "sites" }]);
  });

  it("behält nur den neuesten Schnappschuss und hält starke Schrumpfung zurück", async () => {
    await send(keyA.keyHash, chunk({ entity: "customers", rows: rows(20, "K") }));
    await send(keyA.keyHash, chunk({ entity: "customers", rows: rows(18, "K") }));
    let customers = (await runsOf(SEED.tenants.a.id)).filter((r) => r.entity === "customers");
    expect(customers).toEqual([{ status: "complete", row_count: 18, entity: "customers" }]);

    // Nur noch 5 statt 18: vermutlich Fehler in der Quelle -> zurückhalten, alten Stand behalten.
    expect(await send(keyA.keyHash, chunk({ entity: "customers", rows: rows(5, "K") }))).toMatchObject({
      status: "held",
    });
    customers = (await runsOf(SEED.tenants.a.id)).filter((r) => r.entity === "customers");
    expect(customers.map((r) => [r.status, r.row_count])).toEqual([
      ["complete", 18],
      ["held", 5],
    ]);
    const staged = await queryRows<{ n: number }>(
      t.owner,
      sql`select count(*)::int as n from import_staging_rows where tenant_id = ${SEED.tenants.a.id}`,
    );
    expect(staged[0]?.n).toBeGreaterThan(0);

    // Kommt derselbe zu kleine Stand mit jedem Sync wieder, bleibt der Hinweis an Admins vermerkt.
    const at = new Date("2026-12-01T08:00:00Z");
    await t.owner.update(importRuns).set({ heldNotifiedAt: at }).where(eq(importRuns.status, "held"));
    await send(keyA.keyHash, chunk({ entity: "customers", rows: rows(5, "K") }));
    const held = await t.owner
      .select({ at: importRuns.heldNotifiedAt })
      .from(importRuns)
      .where(eq(importRuns.status, "held"));
    expect(held).toEqual([{ at }]);
  });

  it("neuer vollständiger Stand verwirft einen zurückgehaltenen (keine veraltete Freigabe möglich)", async () => {
    // Stand aus dem vorigen Test: complete 18 + held 5.
    expect(await send(keyA.keyHash, chunk({ entity: "customers", rows: rows(17, "K") }))).toMatchObject({
      status: "complete",
    });
    const customers = (await runsOf(SEED.tenants.a.id)).filter((r) => r.entity === "customers");
    expect(customers.map((r) => [r.status, r.row_count])).toEqual([["complete", 17]]);
  });

  it("optionale Entitäten (Vertrag v1.1) werden nie zurückgehalten, auch leer", async () => {
    await send(keyA.keyHash, chunk({ entity: "assignments", rows: rows(20, "E") }));
    expect(await send(keyA.keyHash, chunk({ entity: "assignments", rows: [] }))).toMatchObject({
      status: "complete",
    });
    const assignments = (await runsOf(SEED.tenants.a.id)).filter((r) => r.entity === "assignments");
    expect(assignments).toEqual([{ status: "complete", row_count: 0, entity: "assignments" }]);
  });

  it("Läufe ohne die neuen Entitäten lassen deren alten Stand unberührt (alter Sync-Dienst)", async () => {
    await send(keyA.keyHash, chunk({ entity: "siteItems", rows: rows(4, "P") }));
    // Ein Lauf eines alten Sync-Dienstes enthält nur die vier Entitäten aus v1.
    for (const entity of ["customers", "sites", "employees", "materials"] as const) {
      await send(keyA.keyHash, chunk({ entity, rows: rows(30, "V") }));
    }
    const items = (await runsOf(SEED.tenants.a.id)).filter((r) => r.entity === "siteItems");
    expect(items).toEqual([{ status: "complete", row_count: 4, entity: "siteItems" }]);
  });

  it("verwirft unvollständige Läufe nach 24 Stunden", async () => {
    const runId = randomUUID();
    await send(keyA.keyHash, chunk({ runId, entity: "materials", total: 2 }));
    await t.owner
      .update(importRuns)
      .set({ createdAt: new Date(Date.now() - 25 * 3600_000) })
      .where(eq(importRuns.runId, runId));
    await send(keyA.keyHash, chunk({ entity: "employees" }));
    const left = await queryRows<{ n: number }>(
      t.owner,
      sql`select count(*)::int as n from import_runs where run_id = ${runId}`,
    );
    expect(left[0]?.n).toBe(0);
  });
});
