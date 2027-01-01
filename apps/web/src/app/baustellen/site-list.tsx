import { Archive, ChevronRight } from "lucide-react";
import Link from "next/link";
import { DataTable, RowTh, SortTh, Td } from "@/components/data-table";
import { StatusChip } from "@/components/status-chip";
import { cardList } from "@/lib/card";
import { formatDateRange } from "@/lib/date-range";
import type { SortState } from "@/lib/table-sort";
import { sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import type { SiteListItem, SiteSort } from "@/server/sites";

const addressOf = (site: SiteListItem) =>
  [site.street, [site.postalCode, site.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") ||
  "Adresse fehlt";

const periodOf = (site: SiteListItem) => formatDateRange(site.startDate, site.endDate) ?? "Kein Zeitraum";

/** Fachlicher Status kommt nur aus WinWorker (`active`), nie aus den Terminen. */
export function SiteStatus({ active }: { active: boolean }) {
  return active ? (
    <StatusChip tone="ok">Aktiv</StatusChip>
  ) : (
    <StatusChip tone="neutral" icon={Archive}>
      Abgeschlossen
    </StatusChip>
  );
}

/**
 * Handy und Tablet: eine durchgehende Liste, ab 640 px Platz mit zwei Bereichen je Eintrag.
 * `prefetch={false}`: keine zusätzliche Abfrage je Eintrag.
 */
export function SiteCards({ sites, className }: { sites: SiteListItem[]; className?: string }) {
  return (
    <ul className={cn(cardList, className)} aria-label="Baustellen">
      {sites.map((site) => (
        <li
          key={site.id}
          className="relative flex items-center gap-3 px-4 py-3 first:rounded-t-xl last:rounded-b-xl hover:bg-surface-2 md:py-4"
        >
          {/* Handy: Status neben der Nummer statt in eigener Zeile, damit die Liste kürzer bleibt. */}
          <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 [overflow-wrap:anywhere] @tablet:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] @tablet:content-start @tablet:items-start @tablet:gap-x-6 @tablet:gap-y-1">
            <p className="text-base font-semibold text-muted @tablet:col-start-2 @tablet:row-start-1">
              <span className="sr-only">Auftrag </span>Nr. {site.number}
            </p>
            <h2 className="col-span-2 text-xl leading-snug font-bold @tablet:col-span-1 @tablet:col-start-1 @tablet:row-start-1">
              {/* Der ganze Eintrag ist anklickbar (`after`), der Linkname bleibt der Baustellenname. */}
              <Link
                href={`/baustellen/${site.id}`}
                prefetch={false}
                className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-accent"
              >
                {site.name}
              </Link>
            </h2>
            <p className="col-span-2 @tablet:col-span-1 @tablet:col-start-1 @tablet:row-start-2">
              {addressOf(site)}
            </p>
            {site.customerName && (
              <p className="col-span-2 @tablet:col-span-1 @tablet:col-start-1 @tablet:row-start-3">
                Kunde: {site.customerName}
              </p>
            )}
            <p className="tabular col-span-2 @tablet:col-span-1 @tablet:col-start-2 @tablet:row-start-2">
              {periodOf(site)}
            </p>
            <div className="col-start-2 row-start-1 @tablet:row-start-3">
              <SiteStatus active={site.active} />
            </div>
          </div>
          <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />
        </li>
      ))}
    </ul>
  );
}

const wrap = "min-w-32 [overflow-wrap:anywhere]";

/**
 * Rechner: Tabelle ab 920 px Platz im Inhalt (1280-px-Fenster mit Seitenleiste und Scrollbalken),
 * Kopf bleibt beim Scrollen stehen.
 */
export function SiteTable({
  sites,
  sorting,
  keep,
  office,
}: {
  sites: SiteListItem[];
  sorting: SortState<SiteSort>;
  keep: Record<string, string | undefined>;
  /** Kunde und Status nur für Büro, Geschäftsführung und Admin. */
  office: boolean;
}) {
  const col = (label: string, column: SiteSort) => (
    <SortTh label={label} {...sortLink("/baustellen", keep, sorting, column)} />
  );
  return (
    <DataTable
      label="Baustellen (Tabelle)"
      visibility="xl:@site-table:block"
      stickyHead
      className="[&_thead_th[aria-sort]]:bg-accent-subtle [&_thead_th[aria-sort]]:text-accent"
    >
      <thead>
        <tr>
          {col("Nr.", "number")}
          {col("Bezeichnung", "name")}
          {col("Anschrift", "city")}
          {office && col("Kunde", "customer")}
          {col("Zeitraum", "period")}
          {office && col("Status", "status")}
        </tr>
      </thead>
      <tbody>
        {sites.map((site) => (
          // Ganze Zeile anklickbar über den Link der Bezeichnung; `transform` macht die Zeile auch in
          // Safari zum Bezugsrahmen für `after`.
          <tr
            key={site.id}
            className="relative [transform:translate(0)] has-[a:focus-visible]:outline-3 has-[a:focus-visible]:-outline-offset-3 has-[a:focus-visible]:outline-accent"
          >
            <RowTh>{site.number}</RowTh>
            <Td className={cn(wrap, "font-semibold")}>
              <Link
                href={`/baustellen/${site.id}`}
                prefetch={false}
                className="underline after:absolute after:inset-0 focus-visible:outline-none"
              >
                {site.name}
              </Link>
            </Td>
            <Td className={wrap}>{addressOf(site)}</Td>
            {office && <Td className={wrap}>{site.customerName ?? "–"}</Td>}
            <Td>{periodOf(site)}</Td>
            {office && (
              <Td className="whitespace-nowrap">
                <SiteStatus active={site.active} />
              </Td>
            )}
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
