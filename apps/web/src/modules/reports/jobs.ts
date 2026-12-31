import { randomUUID } from "node:crypto";
import { reports, type TenantTx } from "@malerhub/db";
import { and, eq, gt, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { makeThumbnail } from "@/server/thumbnail";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "../announcements/domain";
import { badgeCounts } from "../badge-counts";
import { dailyDue, forgetDaily, markDailyDone } from "../daily";
import { activePeople, pushToSubscriptions, type Recipient, subscriptionsFor } from "../job-push";
import { NOTIFY_WINDOW_MS, notifyPeople, OFFICE } from "../notify";
import { withoutMuted } from "../push-mutes";
import { holdQuiet } from "../quiet-hours";
import { deleteDoneBefore, MODULE_ID } from "./domain";
import { storagePrefix } from "./service";

/**
 * Job „Meldungen“ (pg-boss, sofort nach einer neuen Meldung und alle 15 Minuten):
 * 1. Nur Betriebe mit eingeschaltetem Modul: Admin und Büro per Push über neue Meldungen informieren –
 *    jede Meldung höchstens einmal (vorher vermerken über bedingtes UPDATE … WHERE notified_at IS NULL;
 *    schlägt das Senden fehl, wird nicht wiederholt – lieber ein Hinweis zu wenig als doppelte).
 *    Text ohne Personendaten und ohne Inhalt der Meldung.
 *    Ebenso die meldende Person, wenn ihre Meldung in Arbeit oder erledigt ist, und einmal das Büro, wenn eine
 *    Meldung seit 3 Tagen offen ist.
 * 2. Alle Betriebe: Vorschaubild (480 px) für neue Fotos erzeugen; Listen laden das Vorschaubild.
 * 3. Alle Betriebe (auch gesperrte oder mit ausgeschaltetem Modul – die Löschfrist gilt trotzdem):
 *    erledigte Meldungen nach Ablauf der Frist löschen, danach Foto und Vorschaubild.
 * 4. Ebenso: Dateien ohne Meldung löschen (abgebrochener Upload, fehlgeschlagenes Löschen).
 */
export interface ReportsJobDeps {
  jobs: JobsDatabase;
  storage: FileStorage;
  push: PushSender | null;
  now?: () => Date;
}

export interface ReportsTickSummary {
  tenants: number;
  /** Erledigte Meldungen, deren meldende Person informiert wurde. */
  doneNotified: number;
  /** Meldungen „In Arbeit“, deren meldende Person informiert wurde. */
  progressNotified: number;
  /** Lange offene Meldungen, an die das Büro erinnert wurde. */
  staleNotified: number;
  notified: number;
  pushed: number;
  deleted: number;
  photosDeleted: number;
  /** Neu erzeugte Vorschaubilder. */
  thumbnails: number;
}

/** `badge`: neue, noch nicht angesehene offene Meldungen dieser Person (Zähler am App-Symbol). */
export const NEW_REPORTS_MESSAGE = (count: number, badge?: number): PushMessage => ({
  title: "Neue Meldung",
  body:
    count === 1
      ? "Es gibt eine neue Meldung von der Baustelle."
      : `Es gibt ${count} neue Meldungen von der Baustelle.`,
  url: "/meldungen/alle",
  ...(badge === undefined ? {} : { badge }),
});

/** Push an die meldende Person, wenn das Büro erledigt hat (ohne Inhalt und ohne Antworttext). */
export const REPORT_DONE_MESSAGE = (count: number, badge?: number): PushMessage => ({
  title: "Meldung erledigt",
  body:
    count === 1 ? "Das Büro hat Ihre Meldung erledigt." : `Das Büro hat ${count} Ihrer Meldungen erledigt.`,
  url: "/meldungen",
  ...(badge === undefined ? {} : { badge }),
});

/** Push an die meldende Person, wenn das Büro die Meldung in Arbeit nimmt. */
export const REPORT_PROGRESS_MESSAGE = (count: number, badge?: number): PushMessage => ({
  title: "Meldung in Arbeit",
  body:
    count === 1
      ? "Das Büro kümmert sich um Ihre Meldung."
      : `Das Büro kümmert sich um ${count} Ihrer Meldungen.`,
  url: "/meldungen",
  tag: "reports-progress",
  ...(badge === undefined ? {} : { badge }),
});

/** Nach so vielen Tagen ohne Bearbeitung wird das Büro einmal erinnert. */
export const STALE_AFTER_DAYS = 3;

export const STALE_REPORTS_MESSAGE = (count: number): PushMessage => ({
  title: "Meldung noch offen",
  body:
    count === 1
      ? `Eine Meldung ist seit ${STALE_AFTER_DAYS} Tagen oder länger offen.`
      : `${count} Meldungen sind seit ${STALE_AFTER_DAYS} Tagen oder länger offen.`,
  url: "/meldungen/alle",
  tag: "reports-stale",
});

/** Uploads laufen nie so lange; jüngere Dateien ohne Zeile können gerade gespeichert werden. */
const ORPHAN_AFTER_MS = 60 * 60 * 1000;

export async function runReportsTick(deps: ReportsJobDeps): Promise<ReportsTickSummary> {
  const summary: ReportsTickSummary = {
    tenants: 0,
    doneNotified: 0,
    progressNotified: 0,
    staleNotified: 0,
    notified: 0,
    pushed: 0,
    deleted: 0,
    photosDeleted: 0,
    thumbnails: 0,
  };
  let failed = 0;
  const withModule = new Set(await deps.jobs.activeTenants(MODULE_ID));
  // Zähler am App-Symbol zählt auch neue Aushänge mit (gleiche Zahl wie in der App).
  const withAnnouncements = new Set(await deps.jobs.activeTenants(ANNOUNCEMENTS_MODULE));
  for (const tenantId of await deps.jobs.allTenants()) {
    try {
      const now = deps.now?.() ?? new Date();
      if (withModule.has(tenantId)) {
        const modules = withAnnouncements.has(tenantId) ? [MODULE_ID, ANNOUNCEMENTS_MODULE] : [MODULE_ID];
        await notifyTenant(deps, tenantId, modules, now, summary);
        await notifyStatus(deps, tenantId, modules, now, summary);
        await notifyStale(deps, tenantId, now, summary);
      }
      await thumbnailTenant(deps, tenantId, summary);
      await purgeTenant(deps, tenantId, now, summary);
      summary.tenants++;
    } catch (error) {
      failed++;
      console.error(`Meldungen: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
    }
  }
  if (failed > 0) throw new Error(`Meldungen: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

async function notifyTenant(
  deps: ReportsJobDeps,
  tenantId: string,
  modules: readonly string[],
  now: Date,
  summary: ReportsTickSummary,
): Promise<void> {
  // Neue Meldungen vermerken; Empfänger: aktive Admins und Büro, nicht für eigene Meldungen.
  const { claimed, recipients } = await deps.jobs.withTenant(tenantId, async (tx) => {
    const claimed = await tx
      .update(reports)
      .set({ notifiedAt: now })
      .where(isNull(reports.notifiedAt))
      .returning({ createdBy: reports.createdBy });
    if (claimed.length === 0) return { claimed, recipients: [] };
    return { claimed, recipients: await activePeople(tx, { roles: ["admin", "office"] }) };
  });
  summary.notified += claimed.length;

  if (!deps.push || claimed.length === 0 || recipients.length === 0) return;
  try {
    summary.pushed += await sendPush(deps.push, deps.jobs, tenantId, modules, claimed, recipients, now);
  } catch (error) {
    // Vermerkt ist schon: nicht erneut senden, die Löschfrist läuft trotzdem.
    console.warn(`Meldungen: Push für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
  }
}

async function sendPush(
  push: PushSender,
  jobs: JobsDatabase,
  tenantId: string,
  modules: readonly string[],
  claimed: { createdBy: string | null }[],
  recipients: Recipient[],
  now: Date,
): Promise<number> {
  const countFor = (userId: string) => claimed.filter((r) => r.createdBy !== userId).length;
  const candidates = recipients.filter((r) => countFor(r.id) > 0);
  if (candidates.length === 0) return 0;
  const { subs, badges } = await jobs.withTenant(tenantId, async (tx) => {
    const people = await holdQuiet(tx, tenantId, await withoutMuted(tx, candidates, "reports-new"), now);
    if (people.length === 0) return { subs: [], badges: new Map<string, number>() };
    return {
      subs: await subscriptionsFor(
        tx,
        people.map((r) => r.id),
      ),
      badges: await badgeCounts(tx, people, modules),
    };
  });
  return pushToSubscriptions(push, jobs, tenantId, subs, (userId) =>
    NEW_REPORTS_MESSAGE(countFor(userId), badges.get(userId) ?? countFor(userId)),
  );
}

/** Pro Lauf und Betrieb höchstens so viele Vorschaubilder (der Rest folgt im nächsten Lauf). */
const THUMBNAIL_BATCH = 20;

/**
 * Vorschaubild für Meldungen mit Foto, aber ohne Vorschaubild. Idempotent: vermerkt wird nur, solange
 * noch keines gesetzt ist; sonst wird die gerade erzeugte Datei wieder gelöscht. Ein Foto, das sich nicht
 * lesen lässt (oder fehlt), bekommt als Vorschaubild sein eigenes Foto vermerkt: Listen zeigen dann das
 * Original, der Fall wird nicht jeden Lauf wiederholt und blockiert die anderen Meldungen nicht.
 * Vorübergehende Speicherfehler werden im nächsten Lauf erneut versucht.
 */
async function thumbnailTenant(
  deps: ReportsJobDeps,
  tenantId: string,
  summary: ReportsTickSummary,
): Promise<void> {
  const pending = await deps.jobs.withTenant(tenantId, (tx) =>
    tx
      .select({ id: reports.id, photoKey: reports.photoKey })
      .from(reports)
      .where(and(isNotNull(reports.photoKey), isNull(reports.thumbKey)))
      .orderBy(reports.createdAt)
      .limit(THUMBNAIL_BATCH),
  );
  for (const { id, photoKey } of pending) {
    if (!photoKey) continue;
    const key = `${storagePrefix(tenantId)}${randomUUID()}-thumb.jpg`;
    const claim = (thumbKey: string) =>
      deps.jobs.withTenant(tenantId, (tx) =>
        tx
          .update(reports)
          .set({ thumbKey })
          .where(and(eq(reports.id, id), isNull(reports.thumbKey)))
          .returning({ id: reports.id }),
      );
    try {
      const photo = await deps.storage.get(photoKey);
      let thumb: Uint8Array | null = null;
      if (photo) {
        try {
          thumb = await makeThumbnail(photo);
        } catch (error) {
          console.warn(`Meldungen: Foto nicht lesbar, Original dient als Vorschau (${errorName(error)})`);
        }
      }
      if (!thumb) {
        await claim(photoKey);
        continue;
      }
      await deps.storage.put(key, thumb, "image/jpeg");
      if ((await claim(key)).length > 0) summary.thumbnails++;
      else await deps.storage.delete(key);
    } catch (error) {
      await deps.storage.delete(key).catch(() => {});
      console.warn(`Meldungen: Vorschaubild nicht erzeugt, neuer Versuch folgt (${errorName(error)})`);
    }
  }
}

async function purgeTenant(
  deps: ReportsJobDeps,
  tenantId: string,
  now: Date,
  summary: ReportsTickSummary,
): Promise<void> {
  // Löschfrist: erst die Zeilen (Commit), dann die Dateien. Schlägt eine Datei fehl, wird sie unten
  // beim nächsten Lauf als verwaistes Foto gelöscht.
  const deleted = await deps.jobs.withTenant(tenantId, (tx) =>
    tx
      .delete(reports)
      .where(and(eq(reports.status, "done"), lt(reports.doneAt, deleteDoneBefore(now))))
      .returning({ photoKey: reports.photoKey, thumbKey: reports.thumbKey }),
  );
  summary.deleted += deleted.length;
  // Foto und Vorschaubild zählen als ein Foto.
  const results = await Promise.allSettled(
    deleted.map(async (r) => {
      if (r.photoKey) await deps.storage.delete(r.photoKey);
      if (r.thumbKey && r.thumbKey !== r.photoKey) await deps.storage.delete(r.thumbKey);
      return r.photoKey !== null;
    }),
  );
  summary.photosDeleted += results.filter((r) => r.status === "fulfilled" && r.value).length;

  // Konnte eine Datei nicht gelöscht werden, sucht der nächste Lauf wieder.
  const prefix = storagePrefix(tenantId);
  if (results.some((r) => r.status === "rejected")) forgetDaily(deps.storage, prefix);
  if (!dailyDue(deps.storage, prefix, now)) return;

  // Verwaiste Fotos.
  const known = new Set(
    (
      await deps.jobs.withTenant(tenantId, (tx) =>
        tx
          .select({ photo: reports.photoKey, thumb: reports.thumbKey })
          .from(reports)
          .where(isNotNull(reports.photoKey)),
      )
    ).flatMap((r) => [r.photo, r.thumb]),
  );
  let complete = true;
  for (const object of await deps.storage.list(prefix)) {
    if (known.has(object.key) || now.getTime() - object.lastModified.getTime() < ORPHAN_AFTER_MS) continue;
    try {
      await deps.storage.delete(object.key);
      summary.photosDeleted++;
    } catch (error) {
      complete = false;
      console.warn(`Meldungen: Foto nicht gelöscht, neuer Versuch folgt (${errorName(error)})`);
    }
  }
  if (complete) markDailyDone(deps.storage, prefix, now);
}

/**
 * Zeitpunkt für den Vermerk: `now` stammt vom Beginn des Laufs. Hat sich der Stand erst währenddessen geändert,
 * läge der Vermerk davor, und der nächste Lauf würde noch einmal benachrichtigen.
 */
const notBefore = (now: Date, changedAt: AnyPgColumn) =>
  sql`greatest(${now.toISOString()}::timestamptz, ${changedAt})`;

/** Neue Hinweise an meldende Personen: jede Erledigung bzw. jeder Wechsel höchstens einmal. */
async function notifyReporters(
  deps: ReportsJobDeps,
  tenantId: string,
  modules: readonly string[],
  now: Date,
  claim: (tx: TenantTx) => Promise<{ createdBy: string | null }[]>,
  message: (count: number, badge?: number) => PushMessage,
): Promise<{ claimed: number; pushed: number }> {
  const { claimed, subs, badges } = await deps.jobs.withTenant(tenantId, async (tx) => {
    const claimed = await claim(tx);
    const ids = [...new Set(claimed.flatMap((r) => (r.createdBy ? [r.createdBy] : [])))];
    if (ids.length === 0 || !deps.push) return { claimed, subs: [], badges: new Map<string, number>() };
    const active = await activePeople(tx, { ids });
    const people = await holdQuiet(tx, tenantId, await withoutMuted(tx, active, "reports-done"), now);
    if (people.length === 0) return { claimed, subs: [], badges: new Map<string, number>() };
    const subs = await subscriptionsFor(
      tx,
      people.map((p) => p.id),
    );
    return { claimed, subs, badges: await badgeCounts(tx, people, modules) };
  });
  if (!deps.push || subs.length === 0) return { claimed: claimed.length, pushed: 0 };
  try {
    const countFor = (userId: string) => claimed.filter((r) => r.createdBy === userId).length;
    const pushed = await pushToSubscriptions(deps.push, deps.jobs, tenantId, subs, (userId) =>
      message(countFor(userId), badges.get(userId) ?? 0),
    );
    return { claimed: claimed.length, pushed };
  } catch (error) {
    // Vermerkt ist schon: nicht erneut senden.
    console.warn(
      `Meldungen: Push an meldende Personen für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`,
    );
    return { claimed: claimed.length, pushed: 0 };
  }
}

/**
 * Meldende Person informieren, sobald ihre Meldung erledigt oder in Arbeit ist (vorher vermerken; nach
 * erneutem Wechsel wieder). Wer den Stand geändert hat, steht nur im Audit-Log; ändert Büro/Admin die eigene
 * Meldung, kommt der Push also auch an sie selbst (harmlos).
 */
async function notifyStatus(
  deps: ReportsJobDeps,
  tenantId: string,
  modules: readonly string[],
  now: Date,
  summary: ReportsTickSummary,
): Promise<void> {
  const since = new Date(now.getTime() - NOTIFY_WINDOW_MS);
  const done = await notifyReporters(
    deps,
    tenantId,
    modules,
    now,
    (tx) =>
      tx
        .update(reports)
        .set({ doneNotifiedAt: notBefore(now, reports.doneAt) })
        .where(
          and(
            eq(reports.status, "done"),
            isNotNull(reports.createdBy),
            gt(reports.doneAt, since),
            or(isNull(reports.doneNotifiedAt), lt(reports.doneNotifiedAt, reports.doneAt)),
          ),
        )
        .returning({ createdBy: reports.createdBy }),
    REPORT_DONE_MESSAGE,
  );
  // `updated_at` ändert sich nur mit dem Status (`setReportStatus`), ist hier also „in Arbeit seit“.
  const progress = await notifyReporters(
    deps,
    tenantId,
    modules,
    now,
    (tx) =>
      tx
        .update(reports)
        .set({ progressNotifiedAt: notBefore(now, reports.updatedAt) })
        .where(
          and(
            eq(reports.status, "in_progress"),
            isNotNull(reports.createdBy),
            gt(reports.updatedAt, since),
            or(isNull(reports.progressNotifiedAt), lt(reports.progressNotifiedAt, reports.updatedAt)),
          ),
        )
        .returning({ createdBy: reports.createdBy }),
    REPORT_PROGRESS_MESSAGE,
  );
  summary.doneNotified += done.claimed;
  summary.progressNotified += progress.claimed;
  summary.pushed += done.pushed + progress.pushed;
}

/** Büro einmal an Meldungen erinnern, die seit `STALE_AFTER_DAYS` Tagen offen sind („In Arbeit“ zählt nicht). */
async function notifyStale(
  deps: ReportsJobDeps,
  tenantId: string,
  now: Date,
  summary: ReportsTickSummary,
): Promise<void> {
  const claimed = await deps.jobs.withTenant(tenantId, (tx) =>
    tx
      .update(reports)
      .set({ staleNotifiedAt: now })
      .where(
        and(
          eq(reports.status, "open"),
          isNull(reports.staleNotifiedAt),
          lte(reports.updatedAt, new Date(now.getTime() - STALE_AFTER_DAYS * 24 * 60 * 60 * 1000)),
        ),
      )
      .returning({ id: reports.id }),
  );
  summary.staleNotified += claimed.length;
  if (claimed.length === 0) return;
  summary.pushed += await notifyPeople(deps, tenantId, OFFICE, {
    topic: "reports-stale",
    now,
    messageFor: () => STALE_REPORTS_MESSAGE(claimed.length),
  });
}
