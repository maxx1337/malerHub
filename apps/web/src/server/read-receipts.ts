import { authorize } from "@malerhub/auth";
import { announcements, inboxReads, reports, type TenantContext, users } from "@malerhub/db";
import { and, count, eq, inArray, ne, sql } from "drizzle-orm";
import { announcedAt } from "@/modules/announcements/badge";
import { ANNOUNCEMENTS_INBOX } from "@/modules/announcements/domain";
import { REPORTS_INBOX } from "@/modules/reports/badge";
import type { JobsDatabase } from "./db";

/**
 * Lesehäkchen (ADR 0043). Grundlage ist der vorhandene Zeitpunkt „Eingang zuletzt angesehen“
 * (`inbox_reads`), es wird nichts zusätzlich gespeichert. Den Zeitpunkt anderer Personen darf die App-Rolle
 * nicht lesen (RLS, auch Admin nicht). Deshalb zählt die Job-Rolle, und nur das Ergebnis verlässt diese Datei:
 * eine Anzahl je Aushang bzw. „gesehen“ je eigener Meldung. Nie Personen, nie Zeitpunkte.
 */
export interface AnnouncementReads {
  /** Aktive Personen im Betrieb (einschließlich der schreibenden). */
  total: number;
  /** Aushang-ID → wie viele davon die Liste seit der Ankündigung geöffnet haben. */
  seen: Map<string, number>;
}

/** Wie viele haben die Aushänge gesehen? Nur für Personen, die Aushänge schreiben. */
export async function announcementReads(jobs: JobsDatabase, ctx: TenantContext): Promise<AnnouncementReads> {
  authorize(ctx, "announcements.manage");
  return jobs.withTenant(ctx.tenantId, async (tx) => {
    const active = eq(users.status, "active");
    const [people] = await tx.select({ n: count() }).from(users).where(active);
    const rows = await tx
      .select({ id: announcements.id, n: count(inboxReads.userId) })
      .from(announcements)
      .leftJoin(
        inboxReads,
        and(
          eq(inboxReads.inbox, ANNOUNCEMENTS_INBOX),
          sql`${inboxReads.seenAt} >= ${announcedAt}`,
          inArray(inboxReads.userId, tx.select({ id: users.id }).from(users).where(active)),
        ),
      )
      .groupBy(announcements.id);
    return { total: people?.n ?? 0, seen: new Map(rows.map((r) => [r.id, r.n])) };
  });
}

/**
 * Welche der **eigenen** Meldungen hat das Büro gesehen? Gesehen heißt: Jemand anderes, der Meldungen
 * bearbeitet, hat die Liste der offenen Meldungen danach geöffnet (nur sie setzen diesen Zeitpunkt).
 */
export async function reportsSeenByOffice(
  jobs: JobsDatabase,
  ctx: TenantContext,
  reportIds: readonly string[],
): Promise<Set<string>> {
  if (reportIds.length === 0) return new Set();
  const rows = await jobs.withTenant(ctx.tenantId, (tx) =>
    tx
      .selectDistinct({ id: reports.id })
      .from(reports)
      .innerJoin(
        inboxReads,
        and(
          eq(inboxReads.inbox, REPORTS_INBOX),
          ne(inboxReads.userId, ctx.userId),
          sql`${inboxReads.seenAt} >= ${reports.createdAt}`,
        ),
      )
      .where(and(eq(reports.createdBy, ctx.userId), inArray(reports.id, [...reportIds]))),
  );
  return new Set(rows.map((r) => r.id));
}
