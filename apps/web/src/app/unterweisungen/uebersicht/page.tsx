import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { DataTable, RowTh, SortTh, Td, Th } from "@/components/data-table";
import { FilterTabs } from "@/components/filter-tabs";
import { Field, inputClass } from "@/components/form";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { Button, EmptyState, LinkButton } from "@/components/ui";
import { card } from "@/lib/card";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import { RowActions } from "@/modules/training/components/entry-actions";
import { SectionNav } from "@/modules/training/components/section-nav";
import { StateChip } from "@/modules/training/components/state-chip";
import { formatDay, MODULE_ID, today } from "@/modules/training/domain";
import type { TrainingRow } from "@/modules/training/queries";
import { overview } from "@/modules/training/service";
import {
  FILTER_LABEL,
  filterCount,
  isOverviewFilter,
  OVERVIEW_FILTERS,
  OVERVIEW_SORTS,
  type OverviewSort,
  searchRows,
  viewRows,
} from "@/modules/training/view";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Übersicht Unterweisungen" };

const BASE = "/unterweisungen/uebersicht";
type SearchParams = Promise<{ zeigen?: string; q?: string | string[]; sort?: string; ab?: string }>;

/** Wer braucht was bis wann? Tabelle am Rechner, Karten am Handy. Keine Quizergebnisse. */
export default async function TrainingOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.view")) return <NoAccess title="Übersicht" />;
  await requireModule(ctx, MODULE_ID);
  const params = await searchParams;
  const all = await overview(db(), ctx);
  const mayManage = can(ctx, "training.manage");
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const filter = isOverviewFilter(params.zeigen) ? params.zeigen : "alle";
  const sorting = readSort(params, OVERVIEW_SORTS, { sort: "name", descending: false });
  const found = searchRows(all, q);
  const rows = viewRows(found, { filter, ...sorting });

  const filterHref = (zeigen: string) => {
    const query = new URLSearchParams();
    if (zeigen !== "alle") query.set("zeigen", zeigen);
    if (q) query.set("q", q);
    if (params.sort && sorting.sort) query.set("sort", sorting.sort);
    if (params.sort && sorting.descending) query.set("ab", "1");
    return query.size > 0 ? `${BASE}?${query}` : BASE;
  };
  const col = (label: string, column: OverviewSort) => (
    <SortTh
      label={label}
      {...sortLink(BASE, { zeigen: filter === "alle" ? undefined : filter, q }, sorting, column)}
    />
  );
  const actions = (row: TrainingRow) => (
    <RowActions
      assignmentId={row.assignmentId}
      person={row.displayName}
      topic={row.title}
      record={row.last}
      mayManage={mayManage}
    />
  );
  const last = (row: TrainingRow) => (row.last ? formatDay(today(row.last.signedAt)) : "–");
  const name = (row: TrainingRow) => row.displayName + (row.active ? "" : " (gesperrt)");

  return (
    <Page title="Übersicht" back={{ href: "/unterweisungen", label: "Unterweisungen" }} wide>
      <LiveRefresh topics={["training"]} />
      <SectionNav ctx={ctx} active="uebersicht" />
      {all.length === 0 ? (
        <EmptyState
          title="Noch niemandem etwas zugewiesen"
          action={mayManage && <LinkButton href="/unterweisungen/themen">Zu den Themen</LinkButton>}
        >
          Hier steht, wer welche Unterweisung bis wann braucht, sobald ein Thema zugewiesen ist.
        </EmptyState>
      ) : (
        <>
          <form action={BASE} className="flex flex-col gap-3 md:flex-row md:items-end">
            {filter !== "alle" && <input type="hidden" name="zeigen" value={filter} />}
            <div className="flex-1">
              <Field label="Person oder Thema suchen">
                <input type="search" name="q" defaultValue={q} maxLength={100} className={inputClass} />
              </Field>
            </div>
            <Button type="submit" variant="secondary" className="md:w-auto">
              Suchen
            </Button>
          </form>
          <FilterTabs
            label="Filter"
            active={filter}
            items={OVERVIEW_FILTERS.map((id) => ({
              id,
              label: FILTER_LABEL[id],
              count: filterCount(found, id),
              href: filterHref(id),
            }))}
          />
          <ul className="flex flex-col gap-3 xl:hidden" aria-label="Unterweisungen">
            {rows.map((row) => (
              <li key={row.assignmentId} className={cn(card, "flex flex-col gap-3 p-4")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-lg font-semibold wrap-anywhere">{name(row)}</span>
                    <span className="text-lg wrap-anywhere">{row.title}</span>
                  </div>
                  {actions(row)}
                </div>
                <StateChip state={row.state} overdue={row.overdue} />
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-base">
                  <dt>Nächster Termin</dt>
                  <dd>{formatDay(row.dueOn)}</dd>
                  <dt>Zuletzt unterschrieben</dt>
                  <dd>{last(row)}</dd>
                </dl>
                {row.last?.paperMissing && <PaperMissing />}
              </li>
            ))}
          </ul>
          {rows.length > 0 && (
            <DataTable label="Unterweisungen (Tabelle)">
              <thead>
                <tr>
                  {col("Person", "name")}
                  {col("Thema", "thema")}
                  {col("Stand", "stand")}
                  {col("Termin", "termin")}
                  {col("Zuletzt", "zuletzt")}
                  <Th unsortable="Aktionsspalte">
                    <span className="sr-only">Aktionen</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.assignmentId}>
                    <RowTh>{name(row)}</RowTh>
                    <Td className="wrap-anywhere">{row.title}</Td>
                    <Td className="whitespace-nowrap">
                      <StateChip state={row.state} overdue={row.overdue} />
                    </Td>
                    <Td className="whitespace-nowrap tabular-nums">{formatDay(row.dueOn)}</Td>
                    <Td className="whitespace-nowrap tabular-nums">
                      {last(row)}
                      {row.last?.paperMissing && <PaperMissing />}
                    </Td>
                    <Td className="py-1.5 text-right">{actions(row)}</Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
          {rows.length === 0 && (
            <p className="text-lg">
              {q ? `Kein Treffer für „${q}“ in diesem Filter.` : "In diesem Filter gibt es gerade nichts."}
            </p>
          )}
          <LinkButton
            variant="secondary"
            href="/unterweisungen/nachweis"
            download
            className="xl:w-auto xl:self-start"
          >
            Ganze Übersicht als PDF
          </LinkButton>
        </>
      )}
    </Page>
  );
}

const PaperMissing = () => (
  <span className="block text-base font-semibold text-warning">Papierliste fehlt</span>
);
