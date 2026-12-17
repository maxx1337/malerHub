import { can } from "@malerhub/auth";
import { auditLog, users, writeAudit } from "@malerhub/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, Td, Th } from "@/components/data-table";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Protokoll – MalerHub" };

const PAGE_SIZE = 50;

const ACTIONS: Record<(typeof auditLog.$inferSelect)["action"], string> = {
  view: "angesehen",
  create: "angelegt",
  update: "geändert",
  delete: "gelöscht",
  export: "exportiert",
};

/** Bekannte Bereiche; Unbekanntes erscheint mit dem technischen Namen. */
const ENTITIES: Record<string, string> = {
  user: "Person",
  login: "Zugang (Passkeys, Sitzungen)",
  invitation: "Einladungslink",
  tenant: "Betrieb (Name, Status, Module)",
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
  session: "Anmeldungen (andere Geräte abgemeldet)",
};

const PERSON_ENTITIES = ["user", "login"];

type Action = (typeof auditLog.$inferSelect)["action"];
// `Object.hasOwn`, nicht `in`: sonst gelten "constructor" oder "toString" als gültig (Enum-Fehler in Postgres).
const isAction = (v: unknown): v is Action => typeof v === "string" && Object.hasOwn(ACTIONS, v);
const isEntity = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(ENTITIES, v);

const formatTime = (d: Date) =>
  `${d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })} Uhr`;

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ seite?: string; aktion?: string; bereich?: string }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "audit.view")) {
    return (
      <Page title="Protokoll" back={{ href: "/", label: "Start" }}>
        <Notice tone="error">Dafür haben Sie keine Berechtigung.</Notice>
      </Page>
    );
  }
  const params = await searchParams;
  const page = Math.max(1, Math.min(1000, Number.parseInt(params.seite ?? "1", 10) || 1));
  const action = isAction(params.aktion) ? params.aktion : undefined;
  const entity = isEntity(params.bereich) ? params.bereich : undefined;
  const pageHref = (n: number) => {
    const q = new URLSearchParams();
    if (action) q.set("aktion", action);
    if (entity) q.set("bereich", entity);
    q.set("seite", String(n));
    return `/verwaltung/protokoll?${q}`;
  };
  const actor = alias(users, "actor");
  const subject = alias(users, "subject");

  const rows = await db().withTenant(ctx, async (tx) => {
    // Auch das Ansehen des Protokolls wird protokolliert.
    await writeAudit(tx, {
      action: "view",
      entityType: "audit_log",
      details: { page, ...(action && { filterAction: action }), ...(entity && { filterEntity: entity }) },
    });
    return tx
      .select({
        id: auditLog.id,
        action: auditLog.action,
        entityType: auditLog.entityType,
        occurredAt: auditLog.occurredAt,
        actorName: actor.displayName,
        byOperator: sql<boolean>`${auditLog.details}->>'by' = 'operator'`,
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
        ),
      )
      .orderBy(desc(auditLog.occurredAt), desc(auditLog.id))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
  });
  const hasMore = rows.length > PAGE_SIZE;

  return (
    <Page title="Protokoll" back={{ href: "/", label: "Start" }} wide>
      <p className="text-base text-muted">
        Wer hat wann sensible Daten angesehen oder geändert. Nur für Admins sichtbar, ohne Inhalte.
      </p>
      <search className="hidden lg:block">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-base font-semibold">
            Aktion
            <select
              name="aktion"
              defaultValue={action ?? ""}
              className="min-h-12 rounded-xl border-2 border-line-strong bg-surface px-3 text-base font-normal"
            >
              <option value="">Alle</option>
              {Object.entries(ACTIONS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-base font-semibold">
            Bereich
            <select
              name="bereich"
              defaultValue={entity ?? ""}
              className="min-h-12 rounded-xl border-2 border-line-strong bg-surface px-3 text-base font-normal"
            >
              <option value="">Alle</option>
              {Object.entries(ENTITIES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="min-h-12 rounded-xl bg-accent px-5 text-base font-semibold text-on-accent hover:bg-accent-hover"
          >
            Filtern
          </button>
          {(action || entity) && (
            <Link
              href="/verwaltung/protokoll"
              className="flex min-h-12 items-center text-base text-accent underline"
            >
              Filter zurücksetzen
            </Link>
          )}
        </form>
      </search>
      {rows.length === 0 && <Notice>Keine Einträge.</Notice>}
      <ol className="flex flex-col gap-2 lg:hidden">
        {rows.slice(0, PAGE_SIZE).map((r) => (
          <li key={r.id} className="rounded-xl border-2 border-line p-3">
            <p className="text-base text-muted">{formatTime(r.occurredAt)}</p>
            <p className="text-lg">
              <strong>{r.actorName ?? (r.byOperator ? "Betreiber" : "Gelöschte Person oder System")}</strong>:{" "}
              {ENTITIES[r.entityType] ?? r.entityType}
              {PERSON_ENTITIES.includes(r.entityType) && ` (${r.subjectName ?? "gelöschte Person"})`}{" "}
              {ACTIONS[r.action]}
            </p>
          </li>
        ))}
      </ol>
      {rows.length > 0 && (
        <DataTable label="Protokoll (Tabelle)">
          <thead>
            <tr>
              <Th>Zeitpunkt</Th>
              <Th>Wer</Th>
              <Th>Bereich</Th>
              <Th>Aktion</Th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">{formatTime(r.occurredAt)}</Td>
                <Td className="font-semibold">
                  {r.actorName ?? (r.byOperator ? "Betreiber" : "Gelöschte Person oder System")}
                </Td>
                <Td>
                  {ENTITIES[r.entityType] ?? r.entityType}
                  {PERSON_ENTITIES.includes(r.entityType) && ` (${r.subjectName ?? "gelöschte Person"})`}
                </Td>
                <Td className="whitespace-nowrap">{ACTIONS[r.action]}</Td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      <nav className="flex gap-3" aria-label="Seiten">
        {page > 1 && (
          <Link
            href={pageHref(page - 1)}
            className="flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 border-line-strong text-lg font-semibold"
          >
            Neuere
          </Link>
        )}
        {hasMore && (
          <Link
            href={pageHref(page + 1)}
            className="flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 border-line-strong text-lg font-semibold"
          >
            Ältere
          </Link>
        )}
      </nav>
    </Page>
  );
}
