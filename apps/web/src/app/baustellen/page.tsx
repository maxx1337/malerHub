import { can } from "@malerhub/auth";
import { Archive, ChevronRight, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, RowTh, SortTh, Td } from "@/components/data-table";
import { NoAccess, Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState, LinkButton, Notice } from "@/components/ui";
import { card, focusRing } from "@/lib/card";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { listSites, SITE_LIST_LIMIT, SITE_SORTS, type SiteListItem, type SiteSort } from "@/server/sites";

export const metadata: Metadata = { title: "Baustellen – MalerHub" };

const formatDate = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("de-DE") : null);

function period(site: SiteListItem): string | null {
  const start = formatDate(site.startDate);
  const end = formatDate(site.endDate);
  if (start && end) return `${start} bis ${end}`;
  if (start) return `ab ${start}`;
  if (end) return `bis ${end}`;
  return null;
}

const addressOf = (site: SiteListItem) =>
  [site.street, [site.postalCode, site.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");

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
  const mayShowInactive = ctx.role !== "worker";
  const includeInactive = mayShowInactive && params.alle === "1";
  const sorting = readSort(params, SITE_SORTS);
  const list = await listSites(db(), ctx, { query, includeInactive, ...sorting });

  // Kopf-Links der Tabelle: gleiche Spalte erneut = Richtung wechseln; Suche und Filter bleiben.
  const keep = { q: query || undefined, alle: includeInactive ? "1" : undefined };
  const col = (label: string, column: SiteSort) => (
    <SortTh label={label} {...sortLink("/baustellen", keep, sorting, column)} />
  );

  return (
    <Page title="Baustellen" back={{ href: "/", label: "Start" }} wide>
      {ctx.role === "worker" && (
        <LinkButton href="/baustellen/meine" variant="secondary" className="md:w-auto md:self-start">
          Meine Woche
        </LinkButton>
      )}
      <search>
        <form method="get" className={cn(card, "flex flex-col gap-3 p-4")}>
          <label htmlFor="q" className="text-lg font-semibold">
            {mayShowInactive ? "Suchen (Nummer, Name, Ort, Straße)" : "Suchen (Nummer, Name, Ort)"}
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={query}
              maxLength={100}
              enterKeyHint="search"
              className="min-h-14 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-4 text-lg"
            />
            <Button type="submit" className="sm:w-auto">
              <Search aria-hidden="true" className="size-5 shrink-0" />
              Suchen
            </Button>
          </div>
          {mayShowInactive && (
            <label className="flex min-h-12 items-center gap-3 text-lg">
              <input
                type="checkbox"
                name="alle"
                value="1"
                defaultChecked={includeInactive}
                className="size-6 accent-accent"
              />
              Auch abgeschlossene zeigen
            </label>
          )}
        </form>
      </search>

      {list.length === 0 ? (
        <EmptyState title={query ? "Keine Baustelle gefunden." : "Noch keine Baustellen."}>
          {query
            ? "Andere Schreibweise oder einen kürzeren Begriff versuchen."
            : "Sie kommen automatisch aus WinWorker."}
        </EmptyState>
      ) : (
        <>
          <ul className="flex flex-col gap-3 xl:hidden" aria-label="Baustellen">
            {list.map((site) => {
              const address = addressOf(site);
              const when = period(site);
              return (
                <li
                  key={site.id}
                  className={cn(
                    card,
                    "relative flex items-center gap-3 p-4 hover:border-accent",
                    !site.active && "bg-surface-2 text-muted",
                  )}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1 break-words">
                    <h2 className="text-xl font-bold">
                      {/* Die ganze Karte ist anklickbar (`after`), der Linkname bleibt der Baustellenname. */}
                      <Link
                        href={`/baustellen/${site.id}`}
                        className={cn("after:absolute after:inset-0 after:rounded-xl", focusRing)}
                      >
                        {site.name}
                      </Link>
                    </h2>
                    <p className="text-base font-semibold text-muted">Nr. {site.number}</p>
                    {address && <p className="text-lg">{address}</p>}
                    {site.customerName && <p className="text-base text-muted">Kunde: {site.customerName}</p>}
                    {when && <p className="text-base text-muted">{when}</p>}
                    {!site.active && (
                      <StatusChip tone="neutral" icon={Archive}>
                        Abgeschlossen
                      </StatusChip>
                    )}
                  </div>
                  <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />
                </li>
              );
            })}
          </ul>
          <DataTable label="Baustellen (Tabelle)" className="@max-[800px]:[&_tr>*:nth-child(6)]:hidden">
            <thead>
              <tr>
                {col("Nr.", "number")}
                {col("Bezeichnung", "name")}
                {col("Anschrift", "city")}
                {mayShowInactive && col("Kunde", "customer")}
                {col("Zeitraum", "period")}
                {mayShowInactive && col("Status", "status")}
              </tr>
            </thead>
            <tbody>
              {list.map((site) => {
                const address = addressOf(site);
                return (
                  <tr key={site.id} className={site.active ? undefined : "bg-surface-2 text-muted"}>
                    <RowTh>{site.number}</RowTh>
                    <Td className="font-semibold break-words">
                      <Link
                        href={`/baustellen/${site.id}`}
                        className={cn("inline-flex min-h-12 items-center underline", focusRing)}
                      >
                        {site.name}
                      </Link>
                      {!site.active && (
                        <span className="block font-normal @min-[800px]:hidden">Abgeschlossen</span>
                      )}
                    </Td>
                    <Td>{address.replace(/(\d{5}) /, "$1\u00a0")}</Td>
                    {mayShowInactive && <Td>{site.customerName}</Td>}
                    {/* Umbruch nur vor „bis“, nie zwischen „bis“/„ab“ und Datum (schmale Tabelle bei 1024 px). */}
                    <Td>{period(site)?.replace(/(ab|bis) /g, "$1\u00a0")}</Td>
                    {mayShowInactive && (
                      <Td className="whitespace-nowrap">{site.active ? "Aktiv" : "Abgeschlossen"}</Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        </>
      )}
      {list.length === SITE_LIST_LIMIT && (
        <Notice>Es werden nur die ersten {SITE_LIST_LIMIT} angezeigt. Bitte genauer suchen.</Notice>
      )}
    </Page>
  );
}
