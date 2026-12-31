/**
 * Datenbankzugriff der Import-API (WinWorker-Sync, ADR 0013/0016).
 *
 * Die Import-API kennt keinen angemeldeten Benutzer, nur einen API-Schlüssel. Jeder
 * Zugriff läuft deshalb in einer eigenen Transaktion mit der Rolle `import_service`:
 * erst Schlüssel (Hash) finden, dann `app.tenant_id` auf dessen Betrieb setzen.
 * Danach greifen die Policies wie bei `withTenant` – nur für die Import-Tabellen.
 */
import { isOptionalImportEntity } from "@malerhub/shared/winworker-import";
import { and, desc, eq, lt, ne, sql } from "drizzle-orm";
import { importApiKeys, importRuns, importStagingRows, tenants } from "./schema";
import type { AnyDatabase, TenantTx } from "./types";

export type ImportEntityName = (typeof importRuns.$inferSelect)["entity"];
export type ImportRunStatus = (typeof importRuns.$inferSelect)["status"];

export interface ChunkInput {
  runId: string;
  entity: ImportEntityName;
  index: number;
  total: number;
  rows: { externalId: string; data: Record<string, unknown> }[];
}

export type ChunkResult =
  | { kind: "ok"; status: ImportRunStatus; receivedChunks: number; totalChunks: number }
  /** Gleicher Lauf, aber andere Blockanzahl als beim ersten Block. */
  | { kind: "conflict" };

/** Unvollständige Läufe werden nach dieser Zeit verworfen. */
const STALE_AFTER = sql`interval '24 hours'`;
/**
 * Schutz vor Massendeaktivierung: Ist ein vollständiger Schnappschuss kleiner als dieser Anteil des
 * letzten übernommenen, wird er zurückgehalten (`held`) statt übernommen.
 */
export const HOLD_BELOW_RATIO = 0.5;
const HOLD_MIN_PREVIOUS_ROWS = 10;

/**
 * Nimmt einen Block entgegen (idempotent). Läuft im Mandanten-Kontext des Schlüssels.
 * Aufbewahrung: je Entität nur der neueste übernommene Schnappschuss (bei `held` zusätzlich dieser).
 */
export async function receiveChunk(tx: TenantTx, tenantId: string, input: ChunkInput): Promise<ChunkResult> {
  if (input.index === 0) {
    await tx
      .delete(importRuns)
      .where(
        and(
          eq(importRuns.tenantId, tenantId),
          eq(importRuns.status, "receiving"),
          lt(importRuns.createdAt, sql`now() - ${STALE_AFTER}`),
        ),
      );
  }

  await tx
    .insert(importRuns)
    .values({ tenantId, runId: input.runId, entity: input.entity, chunksTotal: input.total })
    .onConflictDoNothing();
  const [run] = await tx
    .select()
    .from(importRuns)
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.runId, input.runId),
        eq(importRuns.entity, input.entity),
      ),
    )
    .for("update");
  if (!run) throw new Error("Import-Lauf nicht gefunden");
  if (run.chunksTotal !== input.total) return { kind: "conflict" };

  const done = (status: ImportRunStatus, received: number): ChunkResult => ({
    kind: "ok",
    status,
    receivedChunks: received,
    totalChunks: run.chunksTotal,
  });
  if (run.status !== "receiving" || run.receivedChunks.includes(input.index)) {
    return done(run.status, run.receivedChunks.length);
  }

  const inserted =
    input.rows.length === 0
      ? []
      : await tx
          .insert(importStagingRows)
          .values(input.rows.map((r) => ({ tenantId, importRunId: run.id, ...r })))
          .onConflictDoNothing()
          .returning({ externalId: importStagingRows.externalId });
  const received = [...run.receivedChunks, input.index];
  const rowCount = run.rowCount + inserted.length;

  if (received.length < run.chunksTotal) {
    await tx.update(importRuns).set({ receivedChunks: received, rowCount }).where(eq(importRuns.id, run.id));
    return done("receiving", received.length);
  }

  const [previous] = await tx
    .select({ id: importRuns.id, rowCount: importRuns.rowCount })
    .from(importRuns)
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.entity, run.entity),
        eq(importRuns.status, "complete"),
      ),
    )
    .orderBy(desc(importRuns.completedAt))
    .limit(1);
  // Seit Vertrag v1.1 optionale Entitäten (Einteilung, Leistungen …) schwanken von Natur aus und
  // deaktivieren nichts: kein „held“-Schutz.
  const held =
    !isOptionalImportEntity(run.entity) &&
    previous !== undefined &&
    previous.rowCount >= HOLD_MIN_PREVIOUS_ROWS &&
    rowCount < previous.rowCount * HOLD_BELOW_RATIO;
  const status: ImportRunStatus = held ? "held" : "complete";

  // Ersetzt dieser Lauf einen schon gemeldeten zurückgehaltenen, bekommen Admins keinen zweiten Hinweis.
  const [heldBefore] = held
    ? await tx
        .select({ notifiedAt: importRuns.heldNotifiedAt })
        .from(importRuns)
        .where(
          and(
            eq(importRuns.tenantId, tenantId),
            eq(importRuns.entity, run.entity),
            eq(importRuns.status, "held"),
          ),
        )
        .orderBy(desc(importRuns.completedAt))
        .limit(1)
    : [];

  await tx
    .update(importRuns)
    .set({
      receivedChunks: received,
      rowCount,
      status,
      completedAt: sql`now()`,
      heldNotifiedAt: heldBefore?.notifiedAt ?? null,
    })
    .where(eq(importRuns.id, run.id));
  // Ältere Schnappschüsse löschen (Datensparsamkeit); bei `held` den letzten übernommenen behalten.
  await tx
    .delete(importRuns)
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.entity, run.entity),
        ne(importRuns.id, run.id),
        ne(importRuns.status, "receiving"),
        held && previous ? ne(importRuns.id, previous.id) : undefined,
      ),
    );
  return done(status, received.length);
}

export interface ImportDatabase {
  /**
   * Sucht den gültigen Schlüssel eines aktiven Betriebs und führt `fn` in dessen Mandanten-Kontext aus.
   * `null`, wenn der Schlüssel unbekannt, widerrufen oder der Betrieb gesperrt ist.
   */
  withImportKey<T>(keyHash: string, fn: (tx: TenantTx, tenantId: string) => Promise<T>): Promise<T | null>;
  /** Schlüssel gültig und Betrieb aktiv? (vor dem Lesen des Bodys) */
  isValidKey(keyHash: string): Promise<boolean>;
  /** Block entgegennehmen; `null` bei ungültigem Schlüssel. */
  receive(keyHash: string, input: ChunkInput): Promise<ChunkResult | null>;
}

export function toImportDatabase(db: AnyDatabase): ImportDatabase {
  const withImportKey: ImportDatabase["withImportKey"] = (keyHash, fn) =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('role', 'import_service', true),
                     set_config('app.tenant_id', '', true),
                     set_config('app.user_id', '', true),
                     set_config('app.role', '', true)`,
      );
      const [key] = await tx
        .select({ tenantId: importApiKeys.tenantId })
        .from(importApiKeys)
        .where(eq(importApiKeys.keyHash, keyHash));
      if (!key) return null;

      await tx.execute(sql`select set_config('app.tenant_id', ${key.tenantId}, true)`);
      const [tenant] = await tx.select({ status: tenants.status }).from(tenants);
      if (tenant?.status !== "active") return null;

      return fn(tx as TenantTx, key.tenantId);
    });
  return {
    withImportKey,
    isValidKey: async (keyHash) => (await withImportKey(keyHash, async () => true)) === true,
    receive: (keyHash, input) => withImportKey(keyHash, (tx, tenantId) => receiveChunk(tx, tenantId, input)),
  };
}
