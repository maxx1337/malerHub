import { randomUUID } from "node:crypto";
import { pushSubscriptions, ROLE_KEYS, type RoleKey, reports, users } from "@malerhub/db";
import { and, eq, gt, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { makeThumbnail } from "@/server/thumbnail";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "../announcements/domain";
import { badgeCounts } from "../badge-counts";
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

const isRoleKey = (value: string): value is RoleKey => (ROLE_KEYS as readonly string[]).includes(value);

/** Push an die meldende Person, wenn das Büro erledigt hat (ohne Inhalt und ohne Antworttext). */
export const REPORT_DONE_MESSAGE = (count: number, badge?: number): PushMessage => ({
  title: "Meldung erledigt",
  body:
    count === 1 ? "Das Büro hat Ihre Meldung erledigt." : `Das Büro hat ${count} Ihrer Meldungen erledigt.`,
  url: "/meldungen",
  ...(badge === undefined ? {} : { badge }),
});

/** Ältere Erledigungen (z. B. vor dieser Funktion) lösen keinen Push mehr aus. */
const DONE_NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Uploads laufen nie so lange; jüngere Dateien ohne Zeile können gerade gespeichert werden. */
const ORPHAN_AFTER_MS = 60 * 60 * 1000;

export async function runReportsTick(deps: ReportsJobDeps): Promise<ReportsTickSummary> {
  const summary: ReportsTickSummary = {
    tenants: 0,
    doneNotified: 0,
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
        await notifyDone(deps, tenantId, modules, now, summary);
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
    const recipients = await tx
      .select({ id: users.id, role: users.roleKey })
      .from(users)
      .where(and(eq(users.status, "active"), inArray(users.roleKey, ["admin", "office"])));
    return {
      claimed,
      recipients: recipients.flatMap((r) => (isRoleKey(r.role) ? [{ ...r, role: r.role }] : [])),
    };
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
  recipients: { id: string; role: RoleKey }[],
  now: Date,
): Promise<number> {
  let pushed = 0;
  const countFor = (userId: string) => claimed.filter((r) => r.createdBy !== userId).length;
  const candidates = recipients.filter((r) => countFor(r.id) > 0);
  const { subs, badges } =
    candidates.length === 0
      ? { subs: [], badges: new Map<string, number>() }
      : await jobs.withTenant(tenantId, async (tx) => {
          const targetPeople = await holdQuiet(
            tx,
            tenantId,
            await withoutMuted(tx, candidates, "reports-new"),
            now,
          );
          if (targetPeople.length === 0) return { subs: [], badges: new Map<string, number>() };
          return {
            subs: await tx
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
                  targetPeople.map((r) => r.id),
                ),
              ),
            badges: await badgeCounts(tx, targetPeople, modules),
          };
        });
  // Je Anzahl und Zählerstand eine Nachricht (meist alle gleich).
  const groups = new Map<string, { count: number; badge: number; subs: typeof subs }>();
  for (const sub of subs) {
    const count = countFor(sub.userId);
    const badge = badges.get(sub.userId) ?? count;
    const key = `${count}/${badge}`;
    const group = groups.get(key) ?? { count, badge, subs: [] };
    group.subs.push(sub);
    groups.set(key, group);
  }
  const expired: string[] = [];
  for (const { count, badge, subs: group } of groups.values()) {
    const result = await push(group, NEW_REPORTS_MESSAGE(count, badge));
    pushed += result.sent;
    expired.push(...result.expired);
  }
  if (expired.length > 0) {
    await jobs.withTenant(tenantId, (tx) =>
      tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, expired)),
    );
  }
  return pushed;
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

/**
 * Meldende Person informieren, sobald ihre Meldung erledigt ist: jede Erledigung höchstens einmal
 * (vorher vermerken; nach Wieder öffnen und erneutem Erledigen wieder). Wer erledigt hat, steht nur im
 * Audit-Log; erledigt Büro/Admin die eigene Meldung, kommt der Push also auch an sie selbst (harmlos).
 */
async function notifyDone(
  deps: ReportsJobDeps,
  tenantId: string,
  modules: readonly string[],
  now: Date,
  summary: ReportsTickSummary,
): Promise<void> {
  const since = new Date(now.getTime() - DONE_NOTIFY_WINDOW_MS);
  const { claimed, subs, badges } = await deps.jobs.withTenant(tenantId, async (tx) => {
    const claimed = await tx
      .update(reports)
      .set({ doneNotifiedAt: now })
      .where(
        and(
          eq(reports.status, "done"),
          isNotNull(reports.createdBy),
          gt(reports.doneAt, since),
          or(isNull(reports.doneNotifiedAt), lt(reports.doneNotifiedAt, reports.doneAt)),
        ),
      )
      .returning({ createdBy: reports.createdBy });
    const ids = [...new Set(claimed.flatMap((r) => (r.createdBy ? [r.createdBy] : [])))];
    if (ids.length === 0 || !deps.push) return { claimed, subs: [], badges: new Map<string, number>() };
    const active = (
      await tx
        .select({ id: users.id, role: users.roleKey })
        .from(users)
        .where(and(inArray(users.id, ids), eq(users.status, "active")))
    ).flatMap((p) => (isRoleKey(p.role) ? [{ id: p.id, role: p.role }] : []));
    const people = await holdQuiet(tx, tenantId, await withoutMuted(tx, active, "reports-done"), now);
    if (people.length === 0) return { claimed, subs: [], badges: new Map<string, number>() };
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
          people.map((p) => p.id),
        ),
      );
    return { claimed, subs, badges: await badgeCounts(tx, people, modules) };
  });
  summary.doneNotified += claimed.length;
  if (!deps.push || subs.length === 0) return;
  try {
    const countFor = (userId: string) => claimed.filter((r) => r.createdBy === userId).length;
    const groups = new Map<string, { count: number; badge: number; subs: typeof subs }>();
    for (const sub of subs) {
      const count = countFor(sub.userId);
      const badge = badges.get(sub.userId) ?? 0;
      const key = `${count}/${badge}`;
      const group = groups.get(key) ?? { count, badge, subs: [] };
      group.subs.push(sub);
      groups.set(key, group);
    }
    const expired: string[] = [];
    for (const { count, badge, subs: group } of groups.values()) {
      const result = await deps.push(group, REPORT_DONE_MESSAGE(count, badge));
      summary.pushed += result.sent;
      expired.push(...result.expired);
    }
    if (expired.length > 0) {
      await deps.jobs.withTenant(tenantId, (tx) =>
        tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, expired)),
      );
    }
  } catch (error) {
    console.warn(`Meldungen: Push „erledigt“ für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
  }
}
