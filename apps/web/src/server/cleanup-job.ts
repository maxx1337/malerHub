import { invitations, pushSubscriptions, sessions, users } from "@malerhub/db";
import { inArray } from "drizzle-orm";
import type { JobsDatabase } from "./db";

/**
 * Täglicher Aufräum-Job (Löschfristen, docs/privacy.md): abgelaufene Sitzungen, nie benutzte
 * abgelaufene Einladungslinks und Push-Abos gesperrter Personen löschen. Idempotent. Die Policies
 * des Job-Dienstes erlauben ohnehin nur „abgelaufen“ – auch ein Fehler hier löscht nichts Gültiges.
 */
export async function runCleanup(jobs: JobsDatabase): Promise<{ tenants: number }> {
  const tenantIds = await jobs.activeTenants();
  for (const tenantId of tenantIds) {
    await jobs.withTenant(tenantId, async (tx) => {
      await tx.delete(sessions);
      await tx.delete(invitations);
      const disabled = tx
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.status, ["disabled"]));
      await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.userId, disabled));
    });
  }
  return { tenants: tenantIds.length };
}
