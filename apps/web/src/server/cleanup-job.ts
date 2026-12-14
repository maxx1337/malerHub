import { invitations, pushSubscriptions, sessions, users } from "@malerhub/db";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { JobsDatabase } from "./db";

/**
 * Täglicher Aufräum-Job (Löschfristen, docs/privacy.md): abgelaufene Sitzungen, nie benutzte
 * abgelaufene Einladungslinks und Push-Abos gesperrter Personen löschen. Idempotent. Die Policies
 * des Job-Dienstes erlauben zusätzlich nur „abgelaufen“ (zweite Schicht).
 */
export async function runCleanup(jobs: JobsDatabase): Promise<{ tenants: number }> {
  const tenantIds = await jobs.activeTenants();
  for (const tenantId of tenantIds) {
    await jobs.withTenant(tenantId, async (tx) => {
      await tx.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
      await tx
        .delete(invitations)
        .where(and(isNull(invitations.usedAt), lt(invitations.expiresAt, sql`now()`)));
      const disabled = tx.select({ id: users.id }).from(users).where(eq(users.status, "disabled"));
      await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.userId, disabled));
    });
  }
  return { tenants: tenantIds.length };
}
