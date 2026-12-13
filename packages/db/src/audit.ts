import { auditLog } from "./schema";
import { currentTenantId, currentUserId } from "./schema/_rls";
import type { TenantTx } from "./types";

type AuditAction = (typeof auditLog.$inferInsert)["action"];

/**
 * Schreibt einen Audit-Eintrag für den Handelnden der aktuellen `withTenant`-Transaktion.
 * Mandant und Benutzer kommen aus dem Transaktionskontext, nicht vom Aufrufer.
 * `details` darf nur IDs/Feldnamen enthalten, keine personenbezogenen Inhalte.
 */
export async function writeAudit(
  tx: TenantTx,
  entry: {
    action: AuditAction;
    entityType: string;
    entityId?: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId: currentTenantId,
    actorUserId: currentUserId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    details: entry.details ?? {},
  });
}
