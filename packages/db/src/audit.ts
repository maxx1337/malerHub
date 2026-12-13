import { auditLog } from "./schema";
import type { TenantTx } from "./types";

type AuditAction = (typeof auditLog.$inferInsert)["action"];

/**
 * Schreibt einen Audit-Eintrag für den aktuellen Benutzer.
 * `details` darf nur IDs/Feldnamen enthalten, keine personenbezogenen Inhalte.
 */
export async function writeAudit(
  tx: TenantTx,
  ctx: { tenantId: string; userId: string },
  entry: {
    action: AuditAction;
    entityType: string;
    entityId?: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId: ctx.tenantId,
    actorUserId: ctx.userId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    details: entry.details ?? {},
  });
}
