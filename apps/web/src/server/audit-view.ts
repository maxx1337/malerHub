import { authorize } from "@malerhub/auth";
import { type AppDatabase, auditLog, type TenantContext, users, writeAudit } from "@malerhub/db";
import { and, asc, desc, eq, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

export type AuditAction = (typeof auditLog.$inferSelect)["action"];

export const AUDIT_PAGE_SIZE = 50;

export const AUDIT_ACTIONS: Record<AuditAction, string> = {
  view: "angesehen",
  create: "angelegt",
  update: "geändert",
  delete: "gelöscht",
  export: "exportiert",
};

/** Bekannte Bereiche; Unbekanntes erscheint mit dem technischen Namen. */
export const AUDIT_ENTITIES: Record<string, string> = {
  user: "Person",
  login: "Zugang (Passkeys, Sitzungen)",
  invitation: "Einladungslink",
  tenant: "Betrieb (Name, Status, Module)",
  tenant_domain: "Eigene Adresse",
  tenant_branding: "Erscheinungsbild (Name, Symbol, Logo, Farbe, Kontaktdaten)",
  customer: "Kunden",
  employee_link: "Zuordnung WinWorker-Mitarbeiter",
  site_contact: "Ansprechpartner der Baustelle",
  entra_config: "Microsoft-Anmeldung",
  import_api_key: "Import-Schlüssel",
  import_run: "WinWorker-Import",
  audit_log: "Protokoll",
  license_check: "Führerscheinkontrolle",
  license_check_photos: "Führerscheinfotos",
  license_check_report: "Führerschein-Nachweis (PDF)",
  license_check_settings: "Einstellungen Führerscheinkontrolle",
  license_driver: "Fahrer",
  report: "Meldungen",
  report_photo: "Meldungsfoto",
  announcement: "Aushang",
  training_topic: "Unterweisungsthema",
  training_content: "Inhalt einer Unterweisung",
  training_package: "Lernpaket",
  training_assignment: "Zuweisung einer Unterweisung",
  training_talk: "Gespräch zur Unterweisung",
  training_record: "Unterweisungsnachweis",
  training_question: "Rückfrage zur Unterweisung",
  training_report: "Unterweisungsliste (PDF)",
  session: "Anmeldungen (andere Geräte abgemeldet)",
  role_permission: "Rechte einer Rolle",
  user_permission: "Zuständigkeiten",
};

/** Bereiche, bei denen der Name der betroffenen Person mit angezeigt wird. */
export const AUDIT_PERSON_ENTITIES = ["user", "login", "user_permission"];

/** Zeitraum in Tagen, zurück von jetzt. */
export const AUDIT_PERIODS = {
  "1": "Letzte 24 Stunden",
  "7": "Letzte 7 Tage",
  "30": "Letzte 30 Tage",
} as const;
export type AuditPeriod = keyof typeof AUDIT_PERIODS;
export const isAuditPeriod = (v: unknown): v is AuditPeriod =>
  typeof v === "string" && Object.hasOwn(AUDIT_PERIODS, v);

export const AUDIT_SORTS = ["zeit", "wer", "bereich", "aktion"] as const;
export type AuditSort = (typeof AUDIT_SORTS)[number];

// `Object.hasOwn`, nicht `in`: sonst gelten "constructor" oder "toString" als gültig (Enum-Fehler in Postgres).
export const isAuditAction = (v: unknown): v is AuditAction =>
  typeof v === "string" && Object.hasOwn(AUDIT_ACTIONS, v);
export const isAuditEntity = (v: unknown): v is string =>
  typeof v === "string" && Object.hasOwn(AUDIT_ENTITIES, v);

/** Sortiert nach dem angezeigten deutschen Namen statt nach dem technischen Wert. */
function byLabel(
  column: SQL | typeof auditLog.entityType | typeof auditLog.action,
  labels: Record<string, string>,
) {
  const cases = Object.entries(labels).map(([key, label]) => sql`when ${key} then ${label}`);
  return sql`lower(case ${column}::text ${sql.join(cases, sql` `)} else ${column}::text end)`;
}

export interface AuditRow {
  id: string;
  action: AuditAction;
  entityType: string;
  occurredAt: Date;
  actorName: string | null;
  byOperator: boolean;
  subjectName: string | null;
}

/**
 * Protokoll des eigenen Betriebs, seitenweise (nur Admin). Das Ansehen wird selbst protokolliert
 * (nur Seite und Filter, keine Inhalte).
 */
export async function listAuditLog(
  db: AppDatabase,
  ctx: TenantContext,
  opts: {
    page?: number;
    action?: AuditAction;
    entity?: string;
    period?: AuditPeriod;
    sort?: AuditSort;
    descending?: boolean;
  },
): Promise<{ rows: AuditRow[]; hasMore: boolean }> {
  authorize(ctx, "audit.view");
  const page = Math.max(1, Math.min(1000, opts.page ?? 1));
  const { action, entity, period } = opts;
  const actor = alias(users, "actor");
  const subject = alias(users, "subject");
  // Ohne Wunsch: neueste zuerst.
  const sort = opts.sort ?? "zeit";
  const descending = opts.sort ? (opts.descending ?? false) : true;
  const dir = descending ? desc : asc;
  const order: SQL[] =
    sort === "wer"
      ? [sql`${dir(sql`lower(${actor.displayName})`)} nulls last`]
      : sort === "bereich"
        ? [dir(byLabel(auditLog.entityType, AUDIT_ENTITIES))]
        : sort === "aktion"
          ? [dir(byLabel(auditLog.action, AUDIT_ACTIONS))]
          : [];

  const rows = await db.withTenant(ctx, async (tx) => {
    await writeAudit(tx, {
      action: "view",
      entityType: "audit_log",
      details: {
        page,
        ...(action && { filterAction: action }),
        ...(entity && { filterEntity: entity }),
        ...(period && { filterDays: Number(period) }),
      },
    });
    return (
      tx
        .select({
          id: auditLog.id,
          action: auditLog.action,
          entityType: auditLog.entityType,
          occurredAt: auditLog.occurredAt,
          actorName: actor.displayName,
          byOperator: sql<boolean>`coalesce(${auditLog.details}->>'by' = 'operator', false)`,
          subjectName: subject.displayName,
        })
        .from(auditLog)
        .leftJoin(actor, eq(actor.id, auditLog.actorUserId))
        .leftJoin(
          subject,
          sql`${auditLog.entityType} in ('user', 'login') and ${subject.id}::text = ${auditLog.entityId}`,
        )
        .where(
          and(
            action ? eq(auditLog.action, action) : undefined,
            entity ? eq(auditLog.entityType, entity) : undefined,
            period
              ? sql`${auditLog.occurredAt} >= now() - make_interval(days => ${Number(period)}::int)`
              : undefined,
          ),
        )
        // Zeitpunkt immer als Zweitsortierung (stabil über Seiten hinweg).
        .orderBy(...order, dir(auditLog.occurredAt), dir(auditLog.id))
        .limit(AUDIT_PAGE_SIZE + 1)
        .offset((page - 1) * AUDIT_PAGE_SIZE)
    );
  });
  return { rows: rows.slice(0, AUDIT_PAGE_SIZE), hasMore: rows.length > AUDIT_PAGE_SIZE };
}
