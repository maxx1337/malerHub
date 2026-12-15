import { pushSubscriptions, reports, users } from "@malerhub/db";
import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { deleteDoneBefore, MODULE_ID } from "./domain";
import { storagePrefix } from "./service";

/**
 * Job „Meldungen“ (pg-boss, sofort nach einer neuen Meldung und alle 15 Minuten):
 * 1. Admin und Büro per Push über neue Meldungen informieren – jede Meldung genau einmal
 *    (vorher vermerken über bedingtes UPDATE … WHERE notified_at IS NULL). Text ohne Personendaten
 *    und ohne Inhalt der Meldung.
 * 2. Erledigte Meldungen nach Ablauf der Frist löschen, danach ihre Fotos.
 * 3. Fotos ohne Meldung löschen (abgebrochener Upload, fehlgeschlagenes Löschen).
 */
export interface ReportsJobDeps {
  jobs: JobsDatabase;
  storage: FileStorage;
  push: PushSender | null;
  now?: () => Date;
}

export interface ReportsTickSummary {
  tenants: number;
  notified: number;
  pushed: number;
  deleted: number;
  photosDeleted: number;
}

export const NEW_REPORTS_MESSAGE = (count: number): PushMessage => ({
  title: "Neue Meldung",
  body:
    count === 1
      ? "Es gibt eine neue Meldung von der Baustelle."
      : `Es gibt ${count} neue Meldungen von der Baustelle.`,
  url: "/meldungen/alle",
});

/** Uploads laufen nie so lange; jüngere Dateien ohne Zeile können gerade gespeichert werden. */
const ORPHAN_AFTER_MS = 60 * 60 * 1000;

export async function runReportsTick(deps: ReportsJobDeps): Promise<ReportsTickSummary> {
  const summary: ReportsTickSummary = { tenants: 0, notified: 0, pushed: 0, deleted: 0, photosDeleted: 0 };
  let failed = 0;
  for (const tenantId of await deps.jobs.activeTenants(MODULE_ID)) {
    try {
      await tickTenant(deps, tenantId, summary);
      summary.tenants++;
    } catch (error) {
      failed++;
      console.error(`Meldungen: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Meldungen: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

async function tickTenant(deps: ReportsJobDeps, tenantId: string, summary: ReportsTickSummary) {
  const now = deps.now?.() ?? new Date();

  // 1. Neue Meldungen vermerken; Empfänger: aktive Admins und Büro, nicht für eigene Meldungen.
  const { claimed, recipients } = await deps.jobs.withTenant(tenantId, async (tx) => {
    const claimed = await tx
      .update(reports)
      .set({ notifiedAt: now })
      .where(isNull(reports.notifiedAt))
      .returning({ createdBy: reports.createdBy });
    if (claimed.length === 0) return { claimed, recipients: [] };
    const recipients = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.status, "active"), inArray(users.roleKey, ["admin", "office"])));
    return { claimed, recipients };
  });
  summary.notified += claimed.length;

  if (deps.push && claimed.length > 0 && recipients.length > 0) {
    const countFor = (userId: string) => claimed.filter((r) => r.createdBy !== userId).length;
    const targets = recipients.filter((r) => countFor(r.id) > 0).map((r) => r.id);
    const subs =
      targets.length === 0
        ? []
        : await deps.jobs.withTenant(tenantId, (tx) =>
            tx
              .select({
                userId: pushSubscriptions.userId,
                endpoint: pushSubscriptions.endpoint,
                p256dh: pushSubscriptions.p256dh,
                auth: pushSubscriptions.auth,
              })
              .from(pushSubscriptions)
              .where(inArray(pushSubscriptions.userId, targets)),
          );
    // Je Anzahl eine Nachricht (meist alle gleich).
    const byCount = new Map<number, typeof subs>();
    for (const sub of subs) {
      const count = countFor(sub.userId);
      byCount.set(count, [...(byCount.get(count) ?? []), sub]);
    }
    const expired: string[] = [];
    for (const [count, group] of byCount) {
      const result = await deps.push(group, NEW_REPORTS_MESSAGE(count));
      summary.pushed += result.sent;
      expired.push(...result.expired);
    }
    if (expired.length > 0) {
      await deps.jobs.withTenant(tenantId, (tx) =>
        tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, expired)),
      );
    }
  }

  // 2. Löschfrist: erst die Zeilen (Commit), dann die Dateien. Schlägt eine Datei fehl, räumt
  //    Schritt 3 sie beim nächsten Lauf als verwaistes Foto weg.
  const deleted = await deps.jobs.withTenant(tenantId, (tx) =>
    tx
      .delete(reports)
      .where(and(eq(reports.status, "done"), lt(reports.doneAt, deleteDoneBefore(now))))
      .returning({ photoKey: reports.photoKey }),
  );
  summary.deleted += deleted.length;
  const deletedKeys = deleted.flatMap((r) => (r.photoKey ? [r.photoKey] : []));
  const results = await Promise.allSettled(deletedKeys.map((key) => deps.storage.delete(key)));
  summary.photosDeleted += results.filter((r) => r.status === "fulfilled").length;

  // 3. Verwaiste Fotos.
  const known = new Set(
    (
      await deps.jobs.withTenant(tenantId, (tx) =>
        tx.select({ key: reports.photoKey }).from(reports).where(isNotNull(reports.photoKey)),
      )
    ).map((r) => r.key),
  );
  for (const object of await deps.storage.list(storagePrefix(tenantId))) {
    if (known.has(object.key) || now.getTime() - object.lastModified.getTime() < ORPHAN_AFTER_MS) continue;
    try {
      await deps.storage.delete(object.key);
      summary.photosDeleted++;
    } catch (error) {
      console.warn(`Meldungen: Foto nicht gelöscht, neuer Versuch folgt (${errorName(error)})`);
    }
  }
}
