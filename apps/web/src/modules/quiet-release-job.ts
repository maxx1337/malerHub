import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "./announcements/domain";
import { badgeCounts } from "./badge-counts";
import { activePeople, pushToSubscriptions, subscriptionsFor } from "./job-push";
import { releaseHeld } from "./quiet-hours";
import { MODULE_ID as REPORTS_MODULE } from "./reports/domain";

/**
 * Job „Ruhezeit vorbei“ (alle 15 Minuten, ADR 0029): Wer während der Ruhezeit Hinweise verpasst hat,
 * bekommt danach **einen** Sammel-Hinweis ohne Inhalt. Alle aktiven Betriebe.
 */
export interface QuietReleaseDeps {
  jobs: JobsDatabase;
  push: PushSender | null;
  now?: () => Date;
}

export interface QuietReleaseSummary {
  tenants: number;
  released: number;
  pushed: number;
}

export const QUIET_RELEASE_MESSAGE = (badge?: number): PushMessage => ({
  title: "Neues in MalerHub",
  body: "Während Ihrer Ruhezeit ist etwas Neues gekommen.",
  url: "/",
  ...(badge === undefined ? {} : { badge }),
});

export async function runQuietRelease(deps: QuietReleaseDeps): Promise<QuietReleaseSummary> {
  const summary: QuietReleaseSummary = { tenants: 0, released: 0, pushed: 0 };
  const now = deps.now?.() ?? new Date();
  const withReports = new Set(await deps.jobs.activeTenants(REPORTS_MODULE));
  const withAnnouncements = new Set(await deps.jobs.activeTenants(ANNOUNCEMENTS_MODULE));
  let failed = 0;
  for (const tenantId of await deps.jobs.activeTenants()) {
    try {
      const modules = [
        ...(withReports.has(tenantId) ? [REPORTS_MODULE] : []),
        ...(withAnnouncements.has(tenantId) ? [ANNOUNCEMENTS_MODULE] : []),
      ];
      const { released, subs, badges } = await deps.jobs.withTenant(tenantId, async (tx) => {
        const released = await releaseHeld(tx, now);
        if (released.length === 0 || !deps.push)
          return { released, subs: [], badges: new Map<string, number>() };
        const people = await activePeople(tx, { ids: released });
        if (people.length === 0) return { released, subs: [], badges: new Map<string, number>() };
        const subs = await subscriptionsFor(
          tx,
          people.map((p) => p.id),
        );
        return { released, subs, badges: await badgeCounts(tx, people, modules) };
      });
      summary.released += released.length;
      summary.tenants++;
      if (!deps.push || subs.length === 0) continue;
      summary.pushed += await pushToSubscriptions(deps.push, deps.jobs, tenantId, subs, (userId) =>
        QUIET_RELEASE_MESSAGE(badges.get(userId) ?? 0),
      );
    } catch (error) {
      failed++;
      console.error(`Ruhezeiten: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Ruhezeiten: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}
