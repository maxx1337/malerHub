import { can } from "@malerhub/auth";
import { Search } from "lucide-react";
import type { Metadata } from "next";
import { FilterForm } from "@/components/filter-form";
import { checkboxClass } from "@/components/form";
import { RememberList } from "@/components/list-memory";
import { NoAccess, Page } from "@/components/page";
import { SortSelect } from "@/components/sort-select";
import { EmptyState, LinkButton, Notice } from "@/components/ui";
import { readSort, sortLink } from "@/lib/table-sort";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { listSites, SITE_LIST_LIMIT, SITE_SORTS, type SiteSort } from "@/server/sites";
import { SiteCards, SiteTable } from "./site-list";

export const metadata: Metadata = { title: "Baustellen" };

/**
 * Beschriftung der Sortierauswahl: Spalte und Richtung in Worten, Pfeile sind nicht eindeutig.
 * `[absteigend, Text]`, in der angebotenen Reihenfolge.
 */
const SORT_OPTIONS: Record<SiteSort, { label: string; directions: [boolean, string][] }> = {
  number: {
    label: "Nr.",
    directions: [
      [true, "größte zuerst"],
      [false, "kleinste zuerst"],
    ],
  },
  name: {
    label: "Bezeichnung",
    directions: [
      [false, "A bis Z"],
      [true, "Z bis A"],
    ],
  },
  city: {
    label: "Ort",
    directions: [
      [false, "A bis Z"],
      [true, "Z bis A"],
    ],
  },
  customer: {
    label: "Kunde",
    directions: [
      [false, "A bis Z"],
      [true, "Z bis A"],
    ],
  },
  period: {
    label: "Zeitraum",
    directions: [
      [true, "neueste zuerst"],
      [false, "älteste zuerst"],
    ],
  },
  status: {
    label: "Status",
    directions: [
      [false, "aktive zuerst"],
      [true, "abgeschlossene zuerst"],
    ],
  },
};

export default async function SitesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    alle?: string | string[];
    sort?: string | string[];
    ab?: string | string[];
  }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "sites.view")) return <NoAccess title="Baustellen" />;
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q : "";
  // Büro: auch abgeschlossene und Straße; Baustelle nur aktive, ohne Straße/PLZ (Wohnadressen von Privatkunden).
  const office = ctx.role !== "worker";
  const includeInactive = office && params.alle === "1";
  // Nach Kunde und Status sortiert nur, wer die Spalten auch sieht (sonst gilt der Standard).
  const columns = SITE_SORTS.filter((s) => office || (s !== "customer" && s !== "status"));
  const chosen = readSort(params, columns);
  // Ohne Wunsch: neueste Nummern oben, sichtbar als „Nr. absteigend“.
  const sorting = chosen.sort ? chosen : { sort: "number" as const, descending: true };
  const list = await listSites(db(), ctx, { query, includeInactive, ...sorting });

  // Sortier-Ziele für Tabellenkopf und Auswahl: Suche und Filter bleiben.
  const keep = { q: query || undefined, alle: includeInactive ? "1" : undefined };
  const sortOptions = columns.flatMap((sort) =>
    SORT_OPTIONS[sort].directions.map(([descending, direction]) => ({
      value: `${sort}:${descending ? 1 : 0}`,
      label: `${SORT_OPTIONS[sort].label}: ${direction}`,
      // Ziel wie beim Klick auf den Spaltenkopf aus der jeweils anderen Richtung.
      href: sortLink("/baustellen", keep, { sort: descending ? sort : undefined, descending: false }, sort)
        .href,
    })),
  );
  const found = list.length === SITE_LIST_LIMIT ? `${SITE_LIST_LIMIT}+` : String(list.length);

  return (
    <Page title="Baustellen" titleInfo={`${found} Treffer`} back={{ href: "/", label: "Start" }} wide>
      {ctx.role === "worker" && (
        <LinkButton href="/baustellen/meine" variant="secondary" className="md:w-auto md:self-start">
          Meine Woche
        </LinkButton>
      )}
      <div className="@container flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {/* `contents`: Feld und Häkchen reihen sich mit der Sortierauswahl ein. */}
          <search className="contents">
            <FilterForm action="/baustellen" className="contents">
              <div className="flex basis-full flex-wrap gap-2 xl:@site-table:flex-1 xl:@site-table:basis-0">
                <span className="relative flex min-w-0 flex-1 basis-56">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted"
                  />
                  <input
                    name="q"
                    type="search"
                    aria-label={office ? "Suchen (Nummer, Name, Ort, Straße)" : "Suchen (Nummer, Name, Ort)"}
                    // Baustelle sucht nicht über die Straße (ADR 0024).
                    placeholder={office ? "Nr., Name, Ort oder Straße" : "Nr., Name oder Ort"}
                    defaultValue={query}
                    maxLength={100}
                    enterKeyHint="search"
                    className="min-h-14 w-full min-w-0 rounded-xl border border-line-strong bg-surface pr-2 pl-10 text-base placeholder:text-muted"
                  />
                </span>
              </div>
              {chosen.sort && <input type="hidden" name="sort" value={chosen.sort} />}
              {chosen.sort && chosen.descending && <input type="hidden" name="ab" value="1" />}
              {office && (
                <label className="flex min-h-12 items-center gap-3 text-base">
                  <input
                    key={String(includeInactive)}
                    type="checkbox"
                    name="alle"
                    value="1"
                    defaultChecked={includeInactive}
                    className={checkboxClass}
                  />
                  Auch abgeschlossene zeigen
                </label>
              )}
            </FilterForm>
          </search>
          <SortSelect
            value={`${sorting.sort}:${sorting.descending ? 1 : 0}`}
            options={sortOptions}
            className="ml-auto xl:@site-table:hidden"
          />
        </div>

        {list.length === 0 ? (
          <EmptyState title={query ? "Keine Baustellen gefunden" : "Noch keine Baustellen."}>
            {query
              ? "Andere Schreibweise oder einen kürzeren Begriff versuchen."
              : "Sie kommen automatisch aus WinWorker."}
          </EmptyState>
        ) : (
          <RememberList path="/baustellen">
            <SiteCards sites={list} className="xl:@site-table:hidden" />
            <SiteTable sites={list} sorting={sorting} keep={keep} office={office} />
          </RememberList>
        )}
      </div>
      {list.length === SITE_LIST_LIMIT && (
        <Notice>Es werden nur die ersten {SITE_LIST_LIMIT} angezeigt. Bitte genauer suchen.</Notice>
      )}
    </Page>
  );
}
