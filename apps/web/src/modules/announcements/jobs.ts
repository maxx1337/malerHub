import { announcementFileDeletions, announcements } from "@malerhub/db";
import { eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { badgeCounts } from "../badge-counts";
import { activePeople, pushToSubscriptions, subscriptionsFor } from "../job-push";
import { withoutMuted } from "../push-mutes";
import { holdQuiet } from "../quiet-hours";
import { MODULE_ID as REPORTS_MODULE } from "../reports/domain";
import { unseenAnnouncementCounts } from "./badge";
import { MODULE_ID } from "./domain";
import { queueFileDeletion, storagePrefix } from "./files";

/**
 * Job „Aushänge“ (pg-boss, sofort nach einem neuen Aushang und alle 15 Minuten):
 * 1. Nur Betriebe mit eingeschaltetem Modul: alle aktiven Personen, für die der Aushang neu ist (nicht
 *    die schreibende Person), per Push informieren; jeder Aushang höchstens einmal (vorher vermerken).
 *    Nach einer Änderung nur, wenn das Büro „erneut benachrichtigen“ gewählt hat.
 *    Text ohne Inhalt des Aushangs (kann Personendaten enthalten).
 * 2. Alle Betriebe (auch gesperrte oder ohne Modul): abgelaufene Aushänge löschen (Policy erlaubt nur
 *    diese), danach die Dateien aller offenen Löschaufträge und Dateien ohne Aushang.
 * Scheitert das Benachrichtigen, läuft das Löschen trotzdem.
 */
export interface AnnouncementsJobDeps {
  jobs: JobsDatabase;
  storage: FileStorage;
  push: PushSender | null;
  now?: () => Date;
}

export interface AnnouncementsTickSummary {
  tenants: number;
  notified: number;
  pushed: number;
  deleted: number;
  filesDeleted: number;
}

/** Uploads laufen nie so lange; jüngere Dateien ohne Aushang können gerade gespeichert werden. */
const ORPHAN_AFTER_MS = 60 * 60 * 1000;

export const NEW_ANNOUNCEMENT_MESSAGE = (badge?: number): PushMessage => ({
  title: "Neuer Aushang",
  body: "Es gibt einen neuen Aushang vom Büro.",
  url: "/aushaenge",
  ...(badge === undefined ? {} : { badge }),
});

/** Geänderter Aushang mit „erneut benachrichtigen“. */
export const CHANGED_ANNOUNCEMENT_MESSAGE = (badge?: number): PushMessage => ({
  ...NEW_ANNOUNCEMENT_MESSAGE(badge),
  title: "Aushang geändert",
  body: "Das Büro hat einen Aushang geändert.",
  tag: "announcements-changed",
});

export async function runAnnouncementsTick(deps: AnnouncementsJobDeps): Promise<AnnouncementsTickSummary> {
  const summary: AnnouncementsTickSummary = {
    tenants: 0,
    notified: 0,
    pushed: 0,
    deleted: 0,
    filesDeleted: 0,
  };
  let failed = 0;
  const withModule = new Set(await deps.jobs.activeTenants(MODULE_ID));
  const withReports = new Set(await deps.jobs.activeTenants(REPORTS_MODULE));
  for (const tenantId of await deps.jobs.allTenants()) {
    const steps = [
      async () => {
        if (!withModule.has(tenantId)) return;
        const modules = withReports.has(tenantId) ? [MODULE_ID, REPORTS_MODULE] : [MODULE_ID];
        await notifyTenant(deps, tenantId, modules, summary);
      },
      () => purgeTenant(deps, tenantId, summary),
    ];
    let ok = true;
    for (const step of steps) {
      try {
        await step();
      } catch (error) {
        ok = false;
        console.error(`Aushänge: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
      }
    }
    if (ok) summary.tenants++;
    else failed++;
  }
  if (failed > 0) throw new Error(`Aushänge: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

async function purgeTenant(
  deps: AnnouncementsJobDeps,
  tenantId: string,
  summary: AnnouncementsTickSummary,
): Promise<void> {
  const { jobs, storage } = deps;
  const deleted = await jobs.withTenant(tenantId, async (tx) => {
    const rows = await tx
      .delete(announcements)
      .where(sql`${announcements.expiresOn} < (now() at time zone 'Europe/Berlin')::date`)
      .returning({ photoKey: announcements.photoKey, thumbKey: announcements.thumbKey });
    await queueFileDeletion(tx, tenantId, rows);
    return rows;
  });
  summary.deleted += deleted.length;

  const remove = async (key: string): Promise<boolean> => {
    try {
      await storage.delete(key);
      summary.filesDeleted++;
      return true;
    } catch (error) {
      console.warn(`Aushänge: Bild nicht gelöscht, neuer Versuch folgt (${errorName(error)})`);
      return false;
    }
  };

  // Offene Löschaufträge: erst die Datei, dann der Auftrag.
  const queued = await jobs.withTenant(tenantId, (tx) =>
    tx.select({ key: announcementFileDeletions.storageKey }).from(announcementFileDeletions),
  );
  for (const { key } of queued) {
    if (await remove(key))
      await jobs.withTenant(tenantId, (tx) =>
        tx.delete(announcementFileDeletions).where(eq(announcementFileDeletions.storageKey, key)),
      );
  }

  // Dateien ohne Aushang (abgebrochenes Speichern). Verweise erst nach der Dateiliste lesen: Was danach
  // gespeichert wurde, steht nicht in der Liste.
  const now = (deps.now?.() ?? new Date()).getTime();
  const waiting = new Set(queued.map((q) => q.key));
  const old = (await storage.list(storagePrefix(tenantId))).filter(
    (o) => !waiting.has(o.key) && now - o.lastModified.getTime() >= ORPHAN_AFTER_MS,
  );
  if (old.length === 0) return;
  const rows = await jobs.withTenant(tenantId, (tx) =>
    tx
      .select({ photo: announcements.photoKey, thumb: announcements.thumbKey })
      .from(announcements)
      .where(isNotNull(announcements.photoKey)),
  );
  const used = new Set(rows.flatMap((r) => [r.photo, r.thumb]));
  for (const { key } of old) if (!used.has(key)) await remove(key);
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
      // Nie vor der Ankündigung, sonst meldet der nächste Lauf dieselbe Änderung noch einmal.
      .set({ notifiedAt: sql`greatest(now(), ${announcements.reannouncedAt})` })
      .where(or(isNull(announcements.notifiedAt), lt(announcements.notifiedAt, announcements.reannouncedAt)))
      .returning({ id: announcements.id, reannouncedAt: announcements.reannouncedAt });
    if (claimed.length === 0 || !deps.push) return { claimed, subs: [], badges: new Map<string, number>() };
    const people = await activePeople(tx);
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
    const subs = await subscriptionsFor(
      tx,
      targets.map((p) => p.id),
    );
    return { claimed, subs, badges: await badgeCounts(tx, targets, modules) };
  });
  summary.notified += claimed.length;
  if (!deps.push || subs.length === 0) return;
  const message = claimed.every((a) => a.reannouncedAt)
    ? CHANGED_ANNOUNCEMENT_MESSAGE
    : NEW_ANNOUNCEMENT_MESSAGE;
  try {
    summary.pushed += await pushToSubscriptions(deps.push, deps.jobs, tenantId, subs, (userId) =>
      message(badges.get(userId) ?? 0),
    );
  } catch (error) {
    // Vermerkt ist schon: nicht erneut senden.
    console.warn(`Aushänge: Push für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
  }
}
