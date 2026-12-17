import { announcements, pushSubscriptions, ROLE_KEYS, type RoleKey, users } from "@malerhub/db";
import { eq, inArray, isNull, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import { badgeCounts } from "../badge-counts";
import { withoutMuted } from "../push-mutes";
import { holdQuiet } from "../quiet-hours";
import { MODULE_ID as REPORTS_MODULE } from "../reports/domain";
import { unseenAnnouncementCounts } from "./badge";
import { MODULE_ID } from "./domain";

/**
 * Job „Aushänge“ (pg-boss, sofort nach einem neuen Aushang und alle 15 Minuten):
 * 1. Nur Betriebe mit eingeschaltetem Modul: alle aktiven Personen, für die der Aushang neu ist (nicht
 *    die schreibende Person), per Push informieren; jeder Aushang höchstens einmal (vorher vermerken).
 *    Text ohne Inhalt des Aushangs (kann Personendaten enthalten).
 * 2. Alle Betriebe: abgelaufene Aushänge löschen (Policy erlaubt nur diese).
 */
export interface AnnouncementsJobDeps {
  jobs: JobsDatabase;
  push: PushSender | null;
  now?: () => Date;
}

export interface AnnouncementsTickSummary {
  tenants: number;
  notified: number;
  pushed: number;
  deleted: number;
}

export const NEW_ANNOUNCEMENT_MESSAGE = (badge?: number): PushMessage => ({
  title: "Neuer Aushang",
  body: "Es gibt einen neuen Aushang vom Büro.",
  url: "/aushaenge",
  ...(badge === undefined ? {} : { badge }),
});

const isRoleKey = (value: string): value is RoleKey => (ROLE_KEYS as readonly string[]).includes(value);

export async function runAnnouncementsTick(deps: AnnouncementsJobDeps): Promise<AnnouncementsTickSummary> {
  const summary: AnnouncementsTickSummary = { tenants: 0, notified: 0, pushed: 0, deleted: 0 };
  let failed = 0;
  const withModule = new Set(await deps.jobs.activeTenants(MODULE_ID));
  const withReports = new Set(await deps.jobs.activeTenants(REPORTS_MODULE));
  for (const tenantId of await deps.jobs.allTenants()) {
    try {
      if (withModule.has(tenantId)) {
        const modules = withReports.has(tenantId) ? [MODULE_ID, REPORTS_MODULE] : [MODULE_ID];
        await notifyTenant(deps, tenantId, modules, summary);
      }
      const deleted = await deps.jobs.withTenant(tenantId, (tx) =>
        tx
          .delete(announcements)
          .where(sql`${announcements.expiresOn} < (now() at time zone 'Europe/Berlin')::date`)
          .returning({ id: announcements.id }),
      );
      summary.deleted += deleted.length;
      summary.tenants++;
    } catch (error) {
      failed++;
      console.error(`Aushänge: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Aushänge: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

async function notifyTenant(
  deps: AnnouncementsJobDeps,
  tenantId: string,
  modules: readonly string[],
  summary: AnnouncementsTickSummary,
): Promise<void> {
  const { claimed, subs, badges } = await deps.jobs.withTenant(tenantId, async (tx) => {
    const claimed = await tx
      .update(announcements)
      .set({ notifiedAt: sql`now()` })
      .where(isNull(announcements.notifiedAt))
      .returning({ id: announcements.id });
    if (claimed.length === 0 || !deps.push) return { claimed, subs: [], badges: new Map<string, number>() };
    const people = (
      await tx.select({ id: users.id, role: users.roleKey }).from(users).where(eq(users.status, "active"))
    ).flatMap((p) => (isRoleKey(p.role) ? [{ id: p.id, role: p.role }] : []));
    const unseen = await unseenAnnouncementCounts(
      tx,
      people.map((p) => p.id),
    );
    const targets = await holdQuiet(
      tx,
      tenantId,
      await withoutMuted(
        tx,
        people.filter((p) => (unseen.get(p.id) ?? 0) > 0),
        "announcements",
      ),
      deps.now?.() ?? new Date(),
    );
    if (targets.length === 0) return { claimed, subs: [], badges: new Map<string, number>() };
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
          targets.map((p) => p.id),
        ),
      );
    return { claimed, subs, badges: await badgeCounts(tx, targets, modules) };
  });
  summary.notified += claimed.length;
  if (!deps.push || subs.length === 0) return;
  try {
    // Je Zählerstand eine Nachricht.
    const groups = new Map<number, typeof subs>();
    for (const sub of subs) {
      const badge = badges.get(sub.userId) ?? 0;
      groups.set(badge, [...(groups.get(badge) ?? []), sub]);
    }
    const expired: string[] = [];
    for (const [badge, group] of groups) {
      const result = await deps.push(group, NEW_ANNOUNCEMENT_MESSAGE(badge));
      summary.pushed += result.sent;
      expired.push(...result.expired);
    }
    if (expired.length > 0) {
      await deps.jobs.withTenant(tenantId, (tx) =>
        tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, expired)),
      );
    }
  } catch (error) {
    // Vermerkt ist schon: nicht erneut senden.
    console.warn(`Aushänge: Push für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
  }
}
