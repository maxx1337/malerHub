import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, SortTh, Td, Th } from "@/components/data-table";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { isSiteSort, listSites, SITE_LIST_LIMIT, type SiteListItem, type SiteSort } from "@/server/sites";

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
  if (!can(ctx, "sites.view")) {
    return (
      <Page title="Baustellen">
        <Notice tone="error">Dafür haben Sie keine Berechtigung.</Notice>
      </Page>
    );
  }
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q : "";
  // Büro: auch abgeschlossene und Straße; Baustelle nur aktive, ohne Straße/PLZ (Wohnadressen von Privatkunden).
  const mayShowInactive = ctx.role !== "worker";
  const includeInactive = mayShowInactive && params.alle === "1";
  const sort = isSiteSort(params.sort) ? params.sort : undefined;
  const descending = params.ab === "1";
  const list = await listSites(db(), ctx, { query, includeInactive, sort, descending });

  // Kopf-Links der Tabelle: gleiche Spalte erneut = Richtung wechseln; Suche und Filter bleiben.
  const sortHref = (column: SiteSort) => {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (includeInactive) next.set("alle", "1");
    next.set("sort", column);
    if (sort === column && !descending) next.set("ab", "1");
    return `/baustellen?${next}`;
  };
  const dirOf = (column: SiteSort) => (sort === column ? (descending ? "desc" : "asc") : null);

  return (
    <Page title="Baustellen" wide>
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      <search>
        <form method="get" className="flex flex-col gap-3 lg:max-w-2xl">
          <label htmlFor="q" className="text-lg font-semibold">
            {mayShowInactive ? "Suchen (Nummer, Name, Ort, Straße)" : "Suchen (Nummer, Name, Ort)"}
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={query}
            maxLength={100}
            enterKeyHint="search"
            className="min-h-14 rounded-xl border-2 border-neutral-300 px-4 text-lg"
          />
          {mayShowInactive && (
            <label className="flex min-h-14 items-center gap-3 text-lg">
              <input
                type="checkbox"
                name="alle"
                value="1"
                defaultChecked={includeInactive}
                className="size-6 accent-sky-800"
              />
              Auch abgeschlossene zeigen
            </label>
          )}
          <button
            type="submit"
            className="min-h-14 rounded-xl bg-sky-800 px-5 text-lg font-semibold text-white hover:bg-sky-900"
          >
            Suchen
          </button>
        </form>
      </search>

      {list.length === 0 ? (
        <p className="text-lg">
          {query
            ? "Keine Baustelle gefunden."
            : "Noch keine Baustellen. Sie kommen automatisch aus WinWorker."}
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden" aria-label="Baustellen">
            {list.map((site) => {
              const address = [site.street, [site.postalCode, site.city].filter(Boolean).join(" ")]
                .filter(Boolean)
                .join(", ");
              const when = period(site);
              return (
                <li
                  key={site.id}
                  className={`rounded-xl border-2 p-4 ${site.active ? "border-neutral-200" : "border-neutral-200 bg-neutral-100 text-neutral-600"}`}
                >
                  <p className="text-base font-semibold text-neutral-600">Nr. {site.number}</p>
                  <h2 className="text-xl font-bold">{site.name}</h2>
                  {address && <p className="text-lg">{address}</p>}
                  {site.customerName && (
                    <p className="text-base text-neutral-700">Kunde: {site.customerName}</p>
                  )}
                  {when && <p className="text-base text-neutral-700">{when}</p>}
                  {!site.active && <p className="text-base font-semibold">Abgeschlossen</p>}
                </li>
              );
            })}
          </ul>
          <DataTable label="Baustellen (Tabelle)">
            <thead>
              <tr>
                <SortTh label="Nr." href={sortHref("number")} direction={dirOf("number")} />
                <SortTh label="Bezeichnung" href={sortHref("name")} direction={dirOf("name")} />
                <SortTh label="Ort" href={sortHref("city")} direction={dirOf("city")} />
                {mayShowInactive && <Th>Kunde</Th>}
                <SortTh label="Zeitraum" href={sortHref("period")} direction={dirOf("period")} />
                {mayShowInactive && <Th>Status</Th>}
              </tr>
            </thead>
            <tbody>
              {list.map((site) => {
                const address = [site.street, [site.postalCode, site.city].filter(Boolean).join(" ")]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <tr key={site.id} className={site.active ? undefined : "bg-neutral-100 text-neutral-600"}>
                    <Td className="whitespace-nowrap font-semibold">{site.number}</Td>
                    <Td className="font-semibold">{site.name}</Td>
                    <Td>{address || "–"}</Td>
                    {mayShowInactive && <Td>{site.customerName ?? "–"}</Td>}
                    <Td className="whitespace-nowrap">{period(site) ?? "–"}</Td>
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
