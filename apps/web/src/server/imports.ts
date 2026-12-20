import { authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  discardHeldRun,
  importRuns,
  releaseHeldRun,
  type TenantContext,
} from "@malerhub/db";
import { desc, ne } from "drizzle-orm";

/** WinWorker-Importe: Laufstatus ansehen, zurückgehaltene Läufe übernehmen oder verwerfen (nur Admin). */

export type ImportEntity = (typeof importRuns.$inferSelect)["entity"];

export interface ImportRunSummary {
  id: string;
  entity: ImportEntity;
  status: (typeof importRuns.$inferSelect)["status"];
  rowCount: number;
  completedAt: Date | null;
  appliedAt: Date | null;
}

/** Abgeschlossene und zurückgehaltene Läufe, neueste zuerst. Nur Laufstatus, keine Staging-Inhalte. */
export async function listImportRuns(db: AppDatabase, ctx: TenantContext): Promise<ImportRunSummary[]> {
  authorize(ctx, "imports.manage");
  return db.withTenant(ctx, (tx) =>
    tx
      .select({
        id: importRuns.id,
        entity: importRuns.entity,
        status: importRuns.status,
        rowCount: importRuns.rowCount,
        completedAt: importRuns.completedAt,
        appliedAt: importRuns.appliedAt,
      })
      .from(importRuns)
      .where(ne(importRuns.status, "receiving"))
      .orderBy(desc(importRuns.completedAt)),
  );
}

/**
 * Zurückgehaltenen Lauf übernehmen (`release`) oder verwerfen (`discard`). `false`, wenn der Lauf
 * nicht (mehr) zurückgehalten ist oder zu einem anderen Betrieb gehört.
 */
export async function reviewHeldRun(
  db: AppDatabase,
  ctx: TenantContext,
  runId: string,
  decision: "release" | "discard",
): Promise<boolean> {
  authorize(ctx, "imports.manage");
  const apply = decision === "release" ? releaseHeldRun : discardHeldRun;
  return db.withTenant(ctx, (tx) => apply(tx, runId));
}
