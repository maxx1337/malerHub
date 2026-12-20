import { pushSubscriptions, ROLE_KEYS, type RoleKey, reminders, reports, sites, users } from "@malerhub/db";
import { and, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import { quietNow } from "../quiet-hours";
import { MODULE_ID } from "./domain";

/**
 * Job „Erinnerungen“ (pg-boss, alle 5 Minuten): fällige „Erinnere mich in …“-Erinnerungen als Push an die
 * Person schicken und die Zeile löschen (Datensparsamkeit).
 *
 * Kein Doppel-Push: Die Zeile wird zuerst bedingt gelöscht (`DELETE … WHERE remind_at <= now RETURNING`),
 * nur die Zeilen, die dieser Lauf wirklich gelöscht hat, werden gesendet. Schlägt das Senden danach fehl,
 * wird nicht wiederholt (lieber eine Erinnerung zu wenig als doppelt, wie bei den Meldungen).
 * Ruhezeiten: Wer gerade Ruhezeit hat, bekommt nichts, die Erinnerung bleibt fällig und kommt danach.
 * Ohne Push-Abo wird die Erinnerung trotzdem gelöscht (sie ist dann nicht zustellbar).
 * Erinnerungen an inzwischen erledigte Meldungen werden ohne Push gelöscht.
 * Push-Text ohne Personendaten und ohne Meldungstext.
 */
export interface RemindersJobDeps {
  jobs: JobsDatabase;
  push: PushSender | null;
  now?: () => Date;
}

export interface RemindersTickSummary {
  tenants: number;
  /** Zugestellte (gelöschte) Erinnerungen. */
  due: number;
  pushed: number;
  /** Ohne Push gelöscht (Meldung erledigt oder nicht mehr da). */
  dropped: number;
}

export const REMINDER_MESSAGE = (siteNumber: string | null, url: string): PushMessage => ({
  title: "Erinnerung",
  body: siteNumber ? `Meldung zu Baustelle ${siteNumber}` : "Meldung ohne Baustelle",
  url,
});

const isRoleKey = (value: string): value is RoleKey => (ROLE_KEYS as readonly string[]).includes(value);
/** Büro-Rollen öffnen die Liste mit der Meldung, die Baustelle die eigene Liste. */
const OFFICE_ROLES: readonly RoleKey[] = ["admin", "office", "management"];

export async function runRemindersTick(deps: RemindersJobDeps): Promise<RemindersTickSummary> {
  const summary: RemindersTickSummary = { tenants: 0, due: 0, pushed: 0, dropped: 0 };
  let failed = 0;
  for (const tenantId of await deps.jobs.activeTenants(MODULE_ID)) {
    try {
      await remindTenant(deps, tenantId, deps.now?.() ?? new Date(), summary);
      summary.tenants++;
    } catch (error) {
      failed++;
      console.error(`Erinnerungen: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Erinnerungen: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

async function remindTenant(
  deps: RemindersJobDeps,
  tenantId: string,
  now: Date,
  summary: RemindersTickSummary,
): Promise<void> {
  const { claimed, subs } = await deps.jobs.withTenant(tenantId, async (tx) => {
    const dueRows = await tx
      .select({ id: reminders.id, userId: reminders.userId })
      .from(reminders)
      .where(and(lte(reminders.remindAt, now), isNotNull(reminders.reportId)));
    if (dueRows.length === 0) return { claimed: [], subs: [] };
    const quiet = await quietNow(tx, [...new Set(dueRows.map((r) => r.userId))], now);
    const ids = dueRows.filter((r) => !quiet.has(r.userId)).map((r) => r.id);
    if (ids.length === 0) return { claimed: [], subs: [] };
    // Bedingt löschen: nur wer hier löscht, sendet (kein Doppel-Push bei parallelen Läufen).
    const deleted = await tx
      .delete(reminders)
      .where(and(inArray(reminders.id, ids), lte(reminders.remindAt, now)))
      .returning({ userId: reminders.userId, reportId: reminders.reportId });
    const reportIds = deleted.flatMap((d) => (d.reportId ? [d.reportId] : []));
    const reportRows =
      reportIds.length === 0
        ? []
        : await tx
            .select({ id: reports.id, status: reports.status, siteNumber: sites.number })
            .from(reports)
            .leftJoin(sites, eq(sites.id, reports.siteId))
            .where(inArray(reports.id, reportIds));
    const byReport = new Map(reportRows.map((r) => [r.id, r]));
    const people = await tx
      .select({ id: users.id, role: users.roleKey })
      .from(users)
      .where(and(inArray(users.id, [...new Set(deleted.map((d) => d.userId))]), eq(users.status, "active")));
    const roleOf = new Map(people.flatMap((p) => (isRoleKey(p.role) ? [[p.id, p.role] as const] : [])));
    const claimed = deleted.flatMap((d) => {
      const report = d.reportId ? byReport.get(d.reportId) : undefined;
      const role = roleOf.get(d.userId);
      if (!report || report.status === "done" || !role) {
        summary.dropped++;
        return [];
      }
      return [{ ...d, siteNumber: report.siteNumber, role }];
    });
    if (claimed.length === 0 || !deps.push) return { claimed, subs: [] };
    const subs = await tx
      .select({
        userId: pushSubscriptions.userId,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(
        inArray(
          pushSubscriptions.userId,
          claimed.map((c) => c.userId),
        ),
      );
    return { claimed, subs };
  });
  summary.due += claimed.length;
  if (!deps.push || subs.length === 0) return;
  const expired: string[] = [];
  for (const c of claimed) {
    const url =
      OFFICE_ROLES.includes(c.role) && c.reportId ? `/meldungen/alle?m=${c.reportId}` : "/meldungen";
    try {
      const result = await deps.push(
        subs.filter((s) => s.userId === c.userId),
        REMINDER_MESSAGE(c.siteNumber, url),
      );
      summary.pushed += result.sent;
      expired.push(...result.expired);
    } catch (error) {
      console.warn(`Erinnerungen: Push für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (expired.length > 0) {
    await deps.jobs.withTenant(tenantId, (tx) =>
      tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, expired)),
    );
  }
}
