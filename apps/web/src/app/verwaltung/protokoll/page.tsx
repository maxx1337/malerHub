import { can } from "@malerhub/auth";
import { auditLog, users, writeAudit } from "@malerhub/db";
import { desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Metadata } from "next";
import Link from "next/link";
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
};

const PERSON_ENTITIES = ["user", "login"];

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ seite?: string }> }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "audit.view")) {
    return (
      <Page title="Protokoll">
        <Notice tone="error">Dafür haben Sie keine Berechtigung.</Notice>
      </Page>
    );
  }
  const page = Math.max(1, Math.min(1000, Number.parseInt((await searchParams).seite ?? "1", 10) || 1));
  const actor = alias(users, "actor");
  const subject = alias(users, "subject");

  const rows = await db().withTenant(ctx, async (tx) => {
    // Auch das Ansehen des Protokolls wird protokolliert.
    await writeAudit(tx, { action: "view", entityType: "audit_log", details: { page } });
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
      .orderBy(desc(auditLog.occurredAt), desc(auditLog.id))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
  });
  const hasMore = rows.length > PAGE_SIZE;

  return (
    <Page title="Protokoll">
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      <p className="text-base text-neutral-700">
        Wer hat wann sensible Daten angesehen oder geändert. Nur für Admins sichtbar, ohne Inhalte.
      </p>
      {rows.length === 0 && <Notice>Keine Einträge.</Notice>}
      <ol className="flex flex-col gap-2">
        {rows.slice(0, PAGE_SIZE).map((r) => (
          <li key={r.id} className="rounded-xl border-2 border-neutral-200 p-3">
            <p className="text-base text-neutral-700">
              {r.occurredAt.toLocaleString("de-DE", {
                dateStyle: "short",
                timeStyle: "short",
                timeZone: "Europe/Berlin",
              })}{" "}
              Uhr
            </p>
            <p className="text-lg">
              <strong>{r.actorName ?? (r.byOperator ? "Betreiber" : "Gelöschte Person oder System")}</strong>:{" "}
              {ENTITIES[r.entityType] ?? r.entityType}
              {PERSON_ENTITIES.includes(r.entityType) && ` (${r.subjectName ?? "gelöschte Person"})`}{" "}
              {ACTIONS[r.action]}
            </p>
          </li>
        ))}
      </ol>
      <nav className="flex gap-3" aria-label="Seiten">
        {page > 1 && (
          <Link
            href={`/verwaltung/protokoll?seite=${page - 1}`}
            className="flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 border-neutral-300 text-lg font-semibold"
          >
            Neuere
          </Link>
        )}
        {hasMore && (
          <Link
            href={`/verwaltung/protokoll?seite=${page + 1}`}
            className="flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 border-neutral-300 text-lg font-semibold"
          >
            Ältere
          </Link>
        )}
      </nav>
    </Page>
  );
}
