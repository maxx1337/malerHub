import { authorize, can } from "@malerhub/auth";
import {
  type AppDatabase,
  type ReportKind,
  type ReportStatus,
  reminders,
  reports,
  sites,
  type TenantContext,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, count, desc, eq, gte, ilike, inArray, or, sql } from "drizzle-orm";
import type { Result } from "@/lib/result";
import { withModule } from "@/server/module-guard";
import { loadMyWeek } from "@/server/my-sites";
import {
  boardDoneSince,
  escapeLike,
  MODULE_ID,
  type ReportInput,
  type SiteOption,
  STATUS_TRANSITIONS,
  sortByPlan,
} from "./domain";
import { isValidRemindAt, type ReminderPreset, remindAtFor } from "./reminders";

/**
 * Anwendungsfälle der Meldungen. Erste Schicht: `authorize` (Rolle) bzw. Besitz; zweite Schicht:
 * RLS über `withModule` (prüft zuerst, ob das Modul im Betrieb eingeschaltet ist; Baustelle sieht nur
 * eigene Meldungen und nur aktive Baustellen).
 */

export type { Result };

export const REPORT_LIST_LIMIT = 200;
export const MY_REPORTS_LIMIT = 20;

export function storagePrefix(tenantId: string): string {
  return `reports/${tenantId}/`;
}

/**
 * Baustellen zur Auswahl im Formular (nur aktive; was die Rolle sieht, begrenzt RLS). Oben stehen die
 * eigenen eingeplanten (heute, dann die nächsten Tage), danach die übrigen nach Nummer. Ohne Zuordnung
 * zu einem WinWorker-Mitarbeiter oder wenn die Einteilung nicht lädt, bleibt es bei der Nummer.
 */
export async function siteOptions(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<SiteOption[]> {
  authorize(ctx, "sites.view");
  const options = await withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .select({ id: sites.id, number: sites.number, name: sites.name })
      .from(sites)
      .where(eq(sites.active, true))
      .orderBy(desc(sql`length(${sites.number})`), desc(sites.number))
      .limit(500);
    return rows.map((r) => ({ id: r.id, label: `${r.number} – ${r.name}` }));
  });
  const week = await loadMyWeek(db, ctx, undefined, now);
  return week.status === "ok" ? sortByPlan(options, week.assignments, week.range.from) : options;
}

/** Gibt es die Meldung zu diesem Outbox-Upload schon? (vor dem Speichern des Fotos prüfen) */
export async function isDuplicate(db: AppDatabase, ctx: TenantContext, idempotencyKey: string) {
  const [row] = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx.select({ id: reports.id }).from(reports).where(eq(reports.idempotencyKey, idempotencyKey)),
  );
  return row !== undefined;
}

/**
 * Meldung anlegen (idempotent über den Idempotency-Key der Outbox). Ist die Baustelle inzwischen
 * nicht mehr sichtbar (z. B. abgeschlossen, während das Handy offline war), wird die Meldung ohne
 * Baustelle gespeichert – sie soll nicht verloren gehen.
 */
export async function createReport(
  db: AppDatabase,
  ctx: TenantContext,
  input: ReportInput & { idempotencyKey: string; photo: { key: string; byteSize: number } | null },
): Promise<{ created: boolean; withoutSite: boolean }> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    let siteId = input.siteId;
    if (siteId) {
      const [site] = await tx
        .select({ id: sites.id })
        .from(sites)
        .where(and(eq(sites.id, siteId), eq(sites.active, true)));
      if (!site) siteId = null;
    }
    const rows = await tx
      .insert(reports)
      .values({
        tenantId: ctx.tenantId,
        createdBy: ctx.userId,
        siteId,
        kind: input.kind,
        text: input.text,
        photoKey: input.photo?.key ?? null,
        photoByteSize: input.photo?.byteSize ?? null,
        idempotencyKey: input.idempotencyKey,
      })
      .onConflictDoNothing({ target: reports.idempotencyKey })
      .returning({ id: reports.id });
    return { created: rows.length > 0, withoutSite: input.siteId !== null && siteId === null };
  });
}

export interface ReportItem {
  id: string;
  kind: ReportKind;
  text: string;
  status: ReportStatus;
  createdAt: Date;
  doneAt: Date | null;
  /** Antwort des Büros an die meldende Person. */
  reply: string | null;
  hasPhoto: boolean;
  site: { id: string; number: string; name: string } | null;
}

export type ReportListItem = ReportItem & { reporterName: string | null };

const itemColumns = {
  id: reports.id,
  kind: reports.kind,
  text: reports.text,
  status: reports.status,
  createdAt: reports.createdAt,
  doneAt: reports.doneAt,
  reply: reports.reply,
  hasPhoto: sql<boolean>`${reports.photoKey} is not null`,
  siteId: reports.siteId,
  siteNumber: sites.number,
  siteName: sites.name,
};

const toItem = <T extends { siteId: string | null; siteNumber: string | null; siteName: string | null }>({
  siteId,
  siteNumber,
  siteName,
  ...rest
}: T) => ({
  ...rest,
  site:
    siteId !== null && siteNumber !== null && siteName !== null
      ? { id: siteId, number: siteNumber, name: siteName }
      : null,
});

/** Eigene Meldungen (neueste zuerst). */
export async function myReports(db: AppDatabase, ctx: TenantContext): Promise<ReportItem[]> {
  const rows = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select(itemColumns)
      .from(reports)
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .where(eq(reports.createdBy, ctx.userId))
      .orderBy(desc(reports.createdAt))
      .limit(MY_REPORTS_LIMIT),
  );
  return rows.map(toItem);
}

export interface ReportFilter {
  status: ReportStatus;
  kind?: ReportKind;
  siteId?: string;
  /** Freitext: Meldungstext, Baustellennummer oder -name. */
  q?: string;
}

/** Bedingungen aus Art, Baustelle und Freitext (die Tabelle `sites` muss mit `leftJoin` eingebunden sein). */
function filterConditions(opts: Omit<ReportFilter, "status">) {
  const q = opts.q?.trim();
  const pattern = q ? `%${escapeLike(q)}%` : null;
  return and(
    opts.kind ? eq(reports.kind, opts.kind) : undefined,
    opts.siteId ? eq(reports.siteId, opts.siteId) : undefined,
    pattern
      ? or(ilike(reports.text, pattern), ilike(sites.number, pattern), ilike(sites.name, pattern))
      : undefined,
  );
}

/**
 * Alle Meldungen des Betriebs (Büro, Geschäftsführung, Admin) nach Status, Art, Baustelle und Text.
 * Bewusst ohne Auswertung je Person (keine Zählung, kein Filter nach Person).
 * Das Ansehen fremder Meldungen (Text, Namen) wird protokolliert, nur mit Anzahl.
 */
export async function listReports(
  db: AppDatabase,
  ctx: TenantContext,
  opts: ReportFilter,
): Promise<ReportListItem[]> {
  authorize(ctx, "reports.view");
  const rows = await withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .select({ ...itemColumns, createdBy: reports.createdBy, reporterName: users.displayName })
      .from(reports)
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .leftJoin(users, eq(users.id, reports.createdBy))
      .where(and(eq(reports.status, opts.status), filterConditions(opts)))
      .orderBy(opts.status === "done" ? desc(reports.doneAt) : desc(reports.createdAt))
      .limit(REPORT_LIST_LIMIT);
    const others = rows.filter((r) => r.createdBy !== ctx.userId).length;
    if (others > 0)
      await writeAudit(tx, { action: "view", entityType: "report", details: { count: others } });
    return rows;
  });
  return rows.map(({ createdBy: _, ...row }) => toItem(row));
}

export interface ReportBoardColumn {
  items: ReportItem[];
  /** Alle Treffer der Spalte (Anzeige ist auf `REPORT_LIST_LIMIT` begrenzt). */
  total: number;
}
export type ReportBoard = Record<ReportStatus, ReportBoardColumn>;

/**
 * Tafel (Büro): die Meldungen in drei Spalten nach Status, gefiltert wie die Liste. Erledigte nur der
 * letzten `BOARD_DONE_DAYS` Tage. Ohne Angaben zur meldenden Person (keine Auswertung je Person).
 * Das Ansehen fremder Meldungen wird protokolliert, nur mit Anzahl.
 */
export async function listReportBoard(
  db: AppDatabase,
  ctx: TenantContext,
  opts: Omit<ReportFilter, "status">,
  now = new Date(),
): Promise<ReportBoard> {
  authorize(ctx, "reports.view");
  const doneSince = boardDoneSince(now);
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    let others = 0;
    const column = async (status: ReportStatus): Promise<ReportBoardColumn> => {
      const where = and(
        eq(reports.status, status),
        status === "done" ? gte(reports.doneAt, doneSince) : undefined,
        filterConditions(opts),
      );
      const rows = await tx
        .select({ ...itemColumns, createdBy: reports.createdBy })
        .from(reports)
        .leftJoin(sites, eq(sites.id, reports.siteId))
        .where(where)
        .orderBy(status === "done" ? desc(reports.doneAt) : desc(reports.createdAt))
        .limit(REPORT_LIST_LIMIT);
      const [counted] = await tx
        .select({ total: count() })
        .from(reports)
        .leftJoin(sites, eq(sites.id, reports.siteId))
        .where(where);
      others += rows.filter((r) => r.createdBy !== ctx.userId).length;
      return {
        items: rows.map(({ createdBy: _, ...row }) => toItem(row)),
        total: counted?.total ?? 0,
      };
    };
    const board = {
      open: await column("open"),
      in_progress: await column("in_progress"),
      done: await column("done"),
    };
    if (others > 0)
      await writeAudit(tx, { action: "view", entityType: "report", details: { count: others } });
    return board;
  });
}

/** Baustellen mit Meldungen im Status (`"all"`: in jedem Status, für die Tafel), für die Auswahl im Filter. */
export async function reportSiteFilterOptions(
  db: AppDatabase,
  ctx: TenantContext,
  status: ReportStatus | "all",
): Promise<{ id: string; label: string }[]> {
  authorize(ctx, "reports.view");
  const rows = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .selectDistinct({ id: sites.id, number: sites.number, name: sites.name })
      .from(reports)
      .innerJoin(sites, eq(sites.id, reports.siteId))
      .where(status === "all" ? undefined : eq(reports.status, status))
      .orderBy(sites.number)
      .limit(500),
  );
  return rows.map((r) => ({ id: r.id, label: `${r.number} – ${r.name}` }));
}

/**
 * Meldungen einer Baustelle (Büro: alle, sonst nur eigene, das begrenzt RLS), offene zuerst.
 * Fremde Meldungen ansehen wird protokolliert (nur Anzahl).
 */
export async function listSiteReports(
  db: AppDatabase,
  ctx: TenantContext,
  siteId: string,
): Promise<ReportListItem[]> {
  const rows = await withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .select({ ...itemColumns, createdBy: reports.createdBy, reporterName: users.displayName })
      .from(reports)
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .leftJoin(users, eq(users.id, reports.createdBy))
      .where(eq(reports.siteId, siteId))
      .orderBy(sql`(${reports.status} = 'done')`, desc(reports.createdAt))
      .limit(REPORT_LIST_LIMIT);
    const others = rows.filter((r) => r.createdBy !== ctx.userId).length;
    if (others > 0)
      await writeAudit(tx, { action: "view", entityType: "report", details: { count: others } });
    return rows;
  });
  return rows.map(({ createdBy: _, reporterName, ...row }) => ({
    ...toItem(row),
    reporterName: can(ctx, "reports.view") ? reporterName : null,
  }));
}

/**
 * Status ändern (Admin, Büro): offen, in Arbeit, erledigt (mit freiwilliger Antwort), wieder öffnen.
 * Nur erlaubte Übergänge (`STATUS_TRANSITIONS`); der Ausgangsstatus steht in der WHERE-Bedingung,
 * so überschreiben sich zwei gleichzeitige Änderungen nicht. Protokolliert.
 */
export async function setReportStatus(
  db: AppDatabase,
  ctx: TenantContext,
  input: { reportId: string; status: ReportStatus; reply?: string | null },
): Promise<Result> {
  authorize(ctx, "reports.manage");
  const from = (Object.keys(STATUS_TRANSITIONS) as ReportStatus[]).filter((s) =>
    STATUS_TRANSITIONS[s].includes(input.status),
  );
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(reports)
      .set(
        input.status === "done"
          ? { status: "done", doneAt: sql`now()`, reply: input.reply ?? null, updatedAt: sql`now()` }
          : { status: input.status, doneAt: null, reply: null, updatedAt: sql`now()` },
      )
      .where(and(eq(reports.id, input.reportId), inArray(reports.status, from)))
      .returning({ id: reports.id });
    if (rows.length === 0) return { ok: false, message: "Die Meldung wurde inzwischen geändert." };
    // Erledigt: die eigene Erinnerung ist überflüssig (fremde löscht der Job beim nächsten Lauf, RLS).
    if (input.status === "done") await tx.delete(reminders).where(eq(reminders.reportId, input.reportId));
    await writeAudit(tx, {
      action: "update",
      entityType: "report",
      entityId: input.reportId,
      details: {
        fields: input.status === "done" && input.reply ? ["status", "reply"] : ["status"],
      },
    });
    return { ok: true, data: undefined };
  });
}

/**
 * Speicherschlüssel des Fotos, wenn die Person die Meldung sehen darf (RLS: eigene, Büro alle).
 * `variant: "thumb"` liefert das Vorschaubild; solange der Job keines erzeugt hat, das Original.
 * Ansehen fremder Meldungsfotos wird protokolliert (`audit: false` nur für reine Berechtigungsprüfung
 * einer Seite, das Bild selbst wird beim Ausliefern protokolliert).
 */
export async function reportPhotoKey(
  db: AppDatabase,
  ctx: TenantContext,
  reportId: string,
  variant: "photo" | "thumb" = "photo",
  opts: { audit?: boolean } = {},
): Promise<string | null> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await tx
      .select({ key: reports.photoKey, thumbKey: reports.thumbKey, createdBy: reports.createdBy })
      .from(reports)
      .where(eq(reports.id, reportId));
    if (!row?.key) return null;
    if (row.createdBy !== ctx.userId) {
      if (!can(ctx, "reports.view")) return null;
      if (opts.audit !== false) {
        await writeAudit(tx, { action: "view", entityType: "report_photo", entityId: reportId });
      }
    }
    return variant === "thumb" ? (row.thumbKey ?? row.key) : row.key;
  });
}

/**
 * Eigene Erinnerungen an Meldungen („Erinnere mich in …“): Zeitpunkt je Meldung. Nur eigene Daten
 * (RLS), kein Audit nötig; es werden keine Inhalte gespeichert oder geloggt.
 */
export async function myReminders(
  db: AppDatabase,
  ctx: TenantContext,
  reportIds: readonly string[],
): Promise<Map<string, Date>> {
  if (reportIds.length === 0) return new Map();
  const rows = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select({ reportId: reminders.reportId, remindAt: reminders.remindAt })
      .from(reminders)
      .where(and(eq(reminders.userId, ctx.userId), inArray(reminders.reportId, [...reportIds]))),
  );
  return new Map(rows.flatMap((r) => (r.reportId ? [[r.reportId, r.remindAt] as const] : [])));
}

/** Erinnerung setzen (ersetzt eine bestehende) für eine Meldung, die die Person sehen darf. */
export async function setReminder(
  db: AppDatabase,
  ctx: TenantContext,
  input: { reportId: string; preset: ReminderPreset },
  now = new Date(),
): Promise<Result<{ remindAt: Date }>> {
  const remindAt = remindAtFor(input.preset, now);
  if (!isValidRemindAt(remindAt, now)) return { ok: false, message: "Dieser Zeitpunkt ist nicht möglich." };
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [report] = await tx
      .select({ status: reports.status })
      .from(reports)
      .where(eq(reports.id, input.reportId));
    if (!report) return { ok: false, message: "Die Meldung gibt es nicht mehr." };
    if (report.status === "done") return { ok: false, message: "Die Meldung ist schon erledigt." };
    await tx
      .insert(reminders)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, reportId: input.reportId, remindAt })
      .onConflictDoUpdate({ target: [reminders.userId, reminders.reportId], set: { remindAt } });
    return { ok: true, data: { remindAt } };
  });
}

/** Eigene Erinnerung an die Meldung entfernen. */
export async function clearReminder(db: AppDatabase, ctx: TenantContext, reportId: string): Promise<Result> {
  await withModule(db, ctx, MODULE_ID, (tx) =>
    tx.delete(reminders).where(and(eq(reminders.userId, ctx.userId), eq(reminders.reportId, reportId))),
  );
  return { ok: true, data: undefined };
}
