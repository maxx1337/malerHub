import { employeeLinks, importRuns } from "@malerhub/db";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import { NOTIFY_WINDOW_MS, notifyPeople } from "@/modules/notify";
import type { JobsDatabase } from "./db";
import type { PushSender } from "./push-delivery";

/** Hinweise rund um den WinWorker-Import (Job `winworker-apply`, ADR 0043). Texte ohne Baustelle und Namen. */
export interface WinworkerNoticeDeps {
  jobs: JobsDatabase;
  push: PushSender | null;
  now?: () => Date;
}

export const PLAN_CHANGED_MESSAGE: PushMessage = {
  title: "Einsatzplan geändert",
  body: "Ihre Einteilung für heute oder morgen hat sich geändert.",
  url: "/baustellen/meine",
};

export const IMPORT_HELD_MESSAGE: PushMessage = {
  title: "WinWorker-Import prüfen",
  body: "Ein Import ist viel kleiner als sonst und wartet auf Ihre Freigabe.",
  url: "/verwaltung/importe",
};

/**
 * Personen informieren, deren Einteilung für heute oder morgen sich geändert hat. Die Übernahme ist schon
 * gespeichert: Ein Fehler hier darf sie nicht als gescheitert erscheinen lassen und wird nicht wiederholt.
 */
export async function notifyPlanChanged(
  deps: WinworkerNoticeDeps,
  tenantId: string,
  employeeExternalIds: readonly string[],
): Promise<number> {
  if (!deps.push || employeeExternalIds.length === 0) return 0;
  try {
    const links = await deps.jobs.withTenant(tenantId, (tx) =>
      tx
        .select({ userId: employeeLinks.userId })
        .from(employeeLinks)
        .where(inArray(employeeLinks.employeeExternalId, [...employeeExternalIds])),
    );
    return await notifyPeople(
      deps,
      tenantId,
      { ids: links.map((l) => l.userId) },
      { topic: "site-plan", now: deps.now?.() ?? new Date(), messageFor: () => PLAN_CHANGED_MESSAGE },
    );
  } catch (error) {
    console.warn(`Einsatzplan: Push für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    return 0;
  }
}

/** Admins einmal informieren, wenn ein Import zurückgehalten wurde (vorher vermerken). Alle aktiven Betriebe. */
export async function runImportNotices(deps: WinworkerNoticeDeps): Promise<{ held: number; pushed: number }> {
  const now = deps.now?.() ?? new Date();
  const summary = { held: 0, pushed: 0 };
  let failed = 0;
  for (const tenantId of await deps.jobs.activeTenants()) {
    try {
      const claimed = await deps.jobs.withTenant(tenantId, (tx) =>
        tx
          .update(importRuns)
          .set({ heldNotifiedAt: now })
          .where(
            and(
              eq(importRuns.status, "held"),
              isNull(importRuns.heldNotifiedAt),
              gt(importRuns.completedAt, new Date(now.getTime() - NOTIFY_WINDOW_MS)),
            ),
          )
          .returning({ id: importRuns.id }),
      );
      summary.held += claimed.length;
      if (claimed.length === 0) continue;
      summary.pushed += await notifyPeople(
        deps,
        tenantId,
        { roles: ["admin"] },
        { topic: "imports-held", now, messageFor: () => IMPORT_HELD_MESSAGE },
      );
    } catch (error) {
      failed++;
      console.error(`Import-Hinweis: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Import-Hinweis: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}
