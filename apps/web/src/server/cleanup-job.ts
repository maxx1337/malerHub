import { invitations, pushSubscriptions, sessions, users } from "@malerhub/db";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { JobsDatabase } from "./db";

/** Nur Anzahlen (fürs Log), keine Personen. */
export type CleanupSummary = {
  tenants: number;
  sessions: number;
  invitations: number;
  pushSubscriptions: number;
};

/**
 * Täglicher Aufräum-Job (Löschfristen, docs/privacy.md): abgelaufene Sitzungen, nie benutzte
 * abgelaufene Einladungslinks und Push-Abos gesperrter Personen löschen. Idempotent. Die Policies
 * des Job-Dienstes erlauben zusätzlich nur „abgelaufen“ (zweite Schicht).
 */
export async function runCleanup(jobs: JobsDatabase): Promise<CleanupSummary> {
  const tenantIds = await jobs.activeTenants();
  const summary: CleanupSummary = {
    tenants: tenantIds.length,
    sessions: 0,
    invitations: 0,
    pushSubscriptions: 0,
  };
  for (const tenantId of tenantIds) {
    await jobs.withTenant(tenantId, async (tx) => {
      const s = await tx
        .delete(sessions)
        .where(lt(sessions.expiresAt, sql`now()`))
        .returning({ id: sessions.id });
      const i = await tx
        .delete(invitations)
        .where(and(isNull(invitations.usedAt), lt(invitations.expiresAt, sql`now()`)))
        .returning({ id: invitations.id });
      const disabled = tx.select({ id: users.id }).from(users).where(eq(users.status, "disabled"));
      const p = await tx
        .delete(pushSubscriptions)
        .where(inArray(pushSubscriptions.userId, disabled))
        .returning({ id: pushSubscriptions.id });
      summary.sessions += s.length;
      summary.invitations += i.length;
      summary.pushSubscriptions += p.length;
    });
  }
  return summary;
}
