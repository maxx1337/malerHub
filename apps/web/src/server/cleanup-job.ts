import { AUDIT_LOG_RETENTION, auditLog, invitations, pushSubscriptions, sessions, users } from "@malerhub/db";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { JobsDatabase } from "./db";

/** Nur Anzahlen (fürs Log), keine Personen. */
export type CleanupSummary = {
  tenants: number;
  sessions: number;
  invitations: number;
  pushSubscriptions: number;
  auditEntries: number;
};

/**
 * Täglicher Aufräum-Job (Löschfristen, docs/privacy.md): abgelaufene Sitzungen, nie benutzte
 * abgelaufene Einladungslinks, Push-Abos gesperrter Personen und Audit-Einträge älter als die Frist
 * (12 Monate) löschen. Läuft für alle Betriebe, auch gesperrte: Die Fristen gelten unabhängig vom
 * Status. Ein Fehler in einem Betrieb bricht die übrigen nicht ab; am Ende gilt der Lauf dann als
 * fehlgeschlagen. Idempotent. Die Policies des Job-Dienstes erlauben zusätzlich nur „abgelaufen“
 * (zweite Schicht).
 */
export async function runCleanup(jobs: JobsDatabase): Promise<CleanupSummary> {
  const summary: CleanupSummary = {
    tenants: 0,
    sessions: 0,
    invitations: 0,
    pushSubscriptions: 0,
    auditEntries: 0,
  };
  let failed = 0;
  for (const tenantId of await jobs.allTenants()) {
    try {
      const counts = await jobs.withTenant(tenantId, async (tx) => {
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
        const a = await tx
          .delete(auditLog)
          .where(lt(auditLog.occurredAt, sql`now() - ${AUDIT_LOG_RETENTION}::interval`))
          .returning({ id: auditLog.id });
        return {
          sessions: s.length,
          invitations: i.length,
          pushSubscriptions: p.length,
          auditEntries: a.length,
        };
      });
      // Erst nach dem Commit zählen, damit ein abgebrochener Betrieb nicht mitgezählt wird.
      summary.sessions += counts.sessions;
      summary.invitations += counts.invitations;
      summary.pushSubscriptions += counts.pushSubscriptions;
      summary.auditEntries += counts.auditEntries;
      summary.tenants++;
    } catch (error) {
      failed++;
      console.error(`Aufräumen: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Aufräumen: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}
