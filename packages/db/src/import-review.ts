import { and, eq, ne } from "drizzle-orm";
import { writeAudit } from "./audit";
import { importRuns } from "./schema";
import type { TenantTx } from "./types";

/**
 * Prüfung zurückgehaltener Importläufe durch den Admin (ADR 0016). Läuft in `withTenant`;
 * RLS erlaubt nur Admins und nur `held`-Läufe.
 */

/** `held` → `complete`; der bisher übernommene Schnappschuss derselben Entität wird ersetzt. */
export async function releaseHeldRun(tx: TenantTx, runId: string): Promise<boolean> {
  const [run] = await tx
    .update(importRuns)
    .set({ status: "complete" })
    .where(and(eq(importRuns.id, runId), eq(importRuns.status, "held")))
    .returning({ id: importRuns.id, entity: importRuns.entity, rowCount: importRuns.rowCount });
  if (!run) return false;
  const replaced = await tx
    .delete(importRuns)
    .where(
      and(eq(importRuns.entity, run.entity), eq(importRuns.status, "complete"), ne(importRuns.id, run.id)),
    )
    .returning({ id: importRuns.id });
  await writeAudit(tx, {
    action: "update",
    entityType: "import_run",
    entityId: run.id,
    details: { status: "complete", replacedRuns: replaced.length },
  });
  return true;
}

/** Zurückgehaltenen Lauf samt Staging-Zeilen verwerfen; der alte Schnappschuss bleibt. */
export async function discardHeldRun(tx: TenantTx, runId: string): Promise<boolean> {
  const [run] = await tx
    .delete(importRuns)
    .where(and(eq(importRuns.id, runId), eq(importRuns.status, "held")))
    .returning({ id: importRuns.id });
  if (!run) return false;
  await writeAudit(tx, { action: "delete", entityType: "import_run", entityId: run.id });
  return true;
}
