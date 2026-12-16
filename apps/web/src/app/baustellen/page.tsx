import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { listSites, SITE_LIST_LIMIT, type SiteListItem } from "@/server/sites";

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
  searchParams: Promise<{ q?: string | string[]; alle?: string | string[] }>;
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
  const list = await listSites(db(), ctx, { query, includeInactive });

  return (
    <Page title="Baustellen">
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      <search>
        <form method="get" className="flex flex-col gap-3">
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
        <ul className="flex flex-col gap-3" aria-label="Baustellen">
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
      )}
      {list.length === SITE_LIST_LIMIT && (
        <Notice>Es werden nur die ersten {SITE_LIST_LIMIT} angezeigt. Bitte genauer suchen.</Notice>
      )}
    </Page>
  );
}
