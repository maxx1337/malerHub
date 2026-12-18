import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, SortTh, Td } from "@/components/data-table";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { readSort, sortLink } from "@/lib/table-sort";
import {
  AUDIT_ACTIONS as ACTIONS,
  AUDIT_SORTS,
  type AuditSort,
  AUDIT_ENTITIES as ENTITIES,
  isAuditAction,
  isAuditEntity,
  listAuditLog,
  AUDIT_PERSON_ENTITIES as PERSON_ENTITIES,
} from "@/server/audit-view";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Protokoll – MalerHub" };

const formatTime = (d: Date) =>
  `${d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })} Uhr`;

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ seite?: string; aktion?: string; bereich?: string; sort?: string; ab?: string }>;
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
  const action = isAuditAction(params.aktion) ? params.aktion : undefined;
  const entity = isAuditEntity(params.bereich) ? params.bereich : undefined;
  // Ohne Wunsch neueste zuerst; die Spalte „Zeitpunkt“ zeigt das an.
  const sorting = readSort(params, AUDIT_SORTS, { sort: "zeit", descending: true });
  const sortParams = params.sort ? { sort: sorting.sort, ab: sorting.descending ? "1" : undefined } : {};
  const pageHref = (n: number) => {
    const q = new URLSearchParams();
    if (action) q.set("aktion", action);
    if (entity) q.set("bereich", entity);
    for (const [k, v] of Object.entries(sortParams)) if (v) q.set(k, v);
    q.set("seite", String(n));
    return `/verwaltung/protokoll?${q}`;
  };
  // Neue Sortierung beginnt wieder auf Seite 1; Filter bleiben.
  const col = (label: string, column: AuditSort) => (
    <SortTh
      label={label}
      {...sortLink("/verwaltung/protokoll", { aktion: action, bereich: entity }, sorting, column)}
    />
  );
  const { rows, hasMore } = await listAuditLog(db(), ctx, {
    page,
    action,
    entity,
    ...(params.sort ? sorting : {}),
  });

  return (
    <Page title="Protokoll" back={{ href: "/", label: "Start" }} wide>
      <p className="text-base text-muted">
        Wer hat wann sensible Daten angesehen oder geändert. Nur für Admins sichtbar, ohne Inhalte.
      </p>
      <search className="hidden xl:block">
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
      <ol className="flex flex-col gap-2 xl:hidden">
        {rows.map((r) => (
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
              {col("Zeitpunkt", "zeit")}
              {col("Wer", "wer")}
              {col("Bereich", "bereich")}
              {col("Aktion", "aktion")}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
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
