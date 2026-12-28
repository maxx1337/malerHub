import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, SortTh, Td } from "@/components/data-table";
import { NoAccess, Page } from "@/components/page";
import { StatusChip, type StatusTone } from "@/components/status-chip";
import { Button, Notice } from "@/components/ui";
import { card, cardList } from "@/lib/card";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import {
  AUDIT_ACTIONS as ACTIONS,
  AUDIT_PERIODS,
  AUDIT_SORTS,
  type AuditAction,
  type AuditSort,
  AUDIT_ENTITIES as ENTITIES,
  isAuditAction,
  isAuditEntity,
  isAuditPeriod,
  listAuditLog,
  AUDIT_PERSON_ENTITIES as PERSON_ENTITIES,
} from "@/server/audit-view";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Protokoll" };

const formatTime = (d: Date) =>
  `${d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })} Uhr`;

const formatClock = (d: Date) =>
  `${d.toLocaleTimeString("de-DE", { timeStyle: "short", timeZone: "Europe/Berlin" })} Uhr`;

const dayLabel = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Berlin",
});

const ACTION_TONE: Record<AuditAction, StatusTone> = {
  view: "neutral",
  create: "ok",
  update: "info",
  delete: "danger",
  export: "neutral",
};

/** Nach Tagen gruppieren, aber nur bei Sortierung nach Zeit (sonst eine Liste in der gewählten Reihenfolge). */
function byDay<T extends { id: string; occurredAt: Date }>(rows: T[], byTime: boolean) {
  const groups: { key: string; day: string | null; rows: T[] }[] = [];
  for (const row of rows) {
    const day = byTime ? dayLabel.format(row.occurredAt) : null;
    const last = groups.at(-1);
    if (last && last.day === day) last.rows.push(row);
    else groups.push({ key: day ?? "alle", day, rows: [row] });
  }
  return groups;
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    seite?: string;
    aktion?: string;
    bereich?: string;
    zeitraum?: string;
    sort?: string;
    ab?: string;
  }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "audit.view")) return <NoAccess title="Protokoll" />;
  const params = await searchParams;
  const page = Math.max(1, Math.min(1000, Number.parseInt(params.seite ?? "1", 10) || 1));
  const action = isAuditAction(params.aktion) ? params.aktion : undefined;
  const entity = isAuditEntity(params.bereich) ? params.bereich : undefined;
  const period = isAuditPeriod(params.zeitraum) ? params.zeitraum : undefined;
  // Ohne Wunsch neueste zuerst; die Spalte „Zeitpunkt“ zeigt das an.
  const sorting = readSort(params, AUDIT_SORTS, { sort: "zeit", descending: true });
  const sortParams = params.sort ? { sort: sorting.sort, ab: sorting.descending ? "1" : undefined } : {};
  const pageHref = (n: number) => {
    const q = new URLSearchParams();
    if (action) q.set("aktion", action);
    if (entity) q.set("bereich", entity);
    if (period) q.set("zeitraum", period);
    for (const [k, v] of Object.entries(sortParams)) if (v) q.set(k, v);
    q.set("seite", String(n));
    return `/verwaltung/protokoll?${q}`;
  };
  // Neue Sortierung beginnt wieder auf Seite 1; Filter bleiben.
  const col = (label: string, column: AuditSort) => (
    <SortTh
      label={label}
      {...sortLink(
        "/verwaltung/protokoll",
        { aktion: action, bereich: entity, zeitraum: period },
        sorting,
        column,
      )}
    />
  );
  const { rows, hasMore } = await listAuditLog(db(), ctx, {
    page,
    action,
    entity,
    period,
    ...(params.sort ? sorting : {}),
  });

  return (
    <Page title="Protokoll" back={{ href: "/", label: "Start" }} wide>
      <p className="text-base text-muted">
        Wer hat wann sensible Daten angesehen oder geändert. Nur für Admins sichtbar, ohne Inhalte.
      </p>
      <search>
        <form
          method="get"
          className={cn(card, "flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-end")}
        >
          <label className="flex flex-col gap-1 text-base font-semibold">
            Aktion
            <select
              name="aktion"
              defaultValue={action ?? ""}
              className="min-h-12 rounded-xl border border-line-strong bg-surface px-3 text-base font-normal"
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
              className="min-h-12 rounded-xl border border-line-strong bg-surface px-3 text-base font-normal"
            >
              <option value="">Alle</option>
              {Object.entries(ENTITIES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-base font-semibold">
            Zeitraum
            <select
              name="zeitraum"
              defaultValue={period ?? ""}
              className="min-h-12 rounded-xl border border-line-strong bg-surface px-3 text-base font-normal"
            >
              <option value="">Alle</option>
              {Object.entries(AUDIT_PERIODS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="compact" className="md:w-auto">
            Filtern
          </Button>
          {(action || entity || period) && (
            <Link
              href="/verwaltung/protokoll"
              className="flex min-h-12 items-center justify-center text-base text-accent underline"
            >
              Filter zurücksetzen
            </Link>
          )}
        </form>
      </search>
      {rows.length === 0 && <Notice>Keine Einträge.</Notice>}
      {rows.length > 0 && (
        <div className="flex flex-col gap-4 xl:hidden">
          {byDay(rows, sorting.sort === "zeit").map((group) => (
            <section key={group.key} aria-label={group.day ?? "Einträge"} className="flex flex-col gap-2">
              {group.day && <h2 className="text-lg font-bold">{group.day}</h2>}
              <ol className={cardList}>
                {group.rows.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 p-4">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <strong className="min-w-0 break-words text-lg">
                        {r.actorName ?? (r.byOperator ? "Betreiber" : "Gelöschte Person oder System")}
                      </strong>
                      <span className="text-base text-muted">
                        {group.day ? formatClock(r.occurredAt) : formatTime(r.occurredAt)}
                      </span>
                    </p>
                    <p className="break-words text-base">
                      {ENTITIES[r.entityType] ?? r.entityType}
                      {PERSON_ENTITIES.includes(r.entityType) && ` (${r.subjectName ?? "gelöschte Person"})`}{" "}
                      {ACTIONS[r.action]}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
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
                <Td className="whitespace-nowrap">
                  <StatusChip tone={ACTION_TONE[r.action]}>{ACTIONS[r.action]}</StatusChip>
                </Td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      <nav className="flex gap-3" aria-label="Seiten">
        {page > 1 && (
          <Link
            href={pageHref(page - 1)}
            className="flex min-h-14 flex-1 items-center justify-center rounded-xl border border-line-strong bg-surface text-lg font-semibold hover:bg-surface-2"
          >
            Neuere
          </Link>
        )}
        {hasMore && (
          <Link
            href={pageHref(page + 1)}
            className="flex min-h-14 flex-1 items-center justify-center rounded-xl border border-line-strong bg-surface text-lg font-semibold hover:bg-surface-2"
          >
            Ältere
          </Link>
        )}
      </nav>
    </Page>
  );
}
