import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, SortTh, Td, Th } from "@/components/data-table";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatDay, MODULE_ID, STATE_LABEL } from "@/modules/license-check/domain";
import {
  isOverviewFilter,
  isOverviewSort,
  type OverviewSort,
  viewOverview,
} from "@/modules/license-check/overview-view";
import { type OverviewRow, overview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requirePermission } from "@/server/session";

export const metadata: Metadata = { title: "Führerscheine – Übersicht – MalerHub" };

const TONE: Record<OverviewRow["state"], string> = {
  open: "bg-neutral-100 text-neutral-900",
  rejected: "bg-amber-100 text-amber-950",
  submitted: "bg-sky-100 text-sky-950",
  approved: "bg-green-100 text-green-900",
  overdue: "bg-red-100 text-red-900",
  none: "bg-neutral-100 text-neutral-900",
};

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{
    geprueft?: string;
    abgelehnt?: string;
    zeigen?: string;
    sort?: string;
    ab?: string;
  }>;
}) {
  const { ctx } = await requirePermission("license.view");
  await requireModule(ctx, MODULE_ID);
  const [{ rows: allRows }, params] = await Promise.all([overview(db(), ctx), searchParams]);
  const mayReview = can(ctx, "license.review");
  const filter = isOverviewFilter(params.zeigen) ? params.zeigen : "alle";
  const sort = isOverviewSort(params.sort) ? params.sort : undefined;
  const descending = params.ab === "1";
  const rows = viewOverview(allRows, { filter, sort, descending });
  const needing = viewOverview(allRows, { filter: "handeln" }).length;
  const reviewable = (row: OverviewRow) =>
    mayReview && row.state === "submitted" && row.openCheckId !== null && row.userId !== ctx.userId;

  const href = (next: { zeigen?: string; sort?: OverviewSort }) => {
    const q = new URLSearchParams();
    const z = next.zeigen ?? filter;
    if (z !== "alle") q.set("zeigen", z);
    const col = next.sort ?? sort;
    if (col) q.set("sort", col);
    if (next.sort && sort === next.sort && !descending) q.set("ab", "1");
    else if (!next.sort && descending) q.set("ab", "1");
    const qs = q.toString();
    return `/fuehrerschein/uebersicht${qs ? `?${qs}` : ""}`;
  };
  const dirOf = (c: OverviewSort) => (sort === c ? (descending ? "desc" : "asc") : null);

  return (
    <Page title="Führerscheine" wide>
      <LiveRefresh topics={["license-check"]} />
      <Link href="/fuehrerschein" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      {params.geprueft && <Notice tone="success">Geprüft. Die Fotos wurden gelöscht.</Notice>}
      {params.abgelehnt && (
        <Notice tone="success">Abgelehnt. Die Person wird gebeten, neu zu fotografieren.</Notice>
      )}
      {allRows.length > 0 && (
        <nav aria-label="Filter" className="hidden gap-2 lg:flex">
          {(
            [
              ["alle", `Alle (${allRows.length})`],
              ["handeln", `Handlungsbedarf (${needing})`],
            ] as const
          ).map(([value, label]) => (
            <Link
              key={value}
              href={href({ zeigen: value })}
              aria-current={filter === value ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center rounded-xl border-2 px-4 text-base font-semibold",
                filter === value
                  ? "border-sky-800 bg-sky-800 text-white"
                  : "border-neutral-300 hover:bg-neutral-100",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      {allRows.length === 0 ? (
        <p className="text-lg">Noch keine Fahrer eingetragen.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden" aria-label="Fahrer">
            {rows.map((row) => (
              <li key={row.userId} className="flex flex-col gap-2 rounded-xl border-2 border-neutral-200 p-4">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-lg font-semibold">
                    {row.displayName}
                    {!row.active && " (gesperrt)"}
                  </span>
                  <span className={cn("rounded-lg px-2 py-1 text-base font-semibold", TONE[row.state])}>
                    {row.state === "none" ? "Noch keine Kontrolle" : STATE_LABEL[row.state]}
                  </span>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-base text-neutral-800">
                  <dt>Nötige Klassen</dt>
                  <dd>{row.requiredClasses.join(", ")}</dd>
                  <dt>Zuletzt geprüft</dt>
                  <dd>
                    {row.latestApproved
                      ? `${formatDay(row.latestApproved.checkedOn)} (${row.latestApproved.reviewerName})`
                      : "–"}
                  </dd>
                  {row.latestApproved && (
                    <>
                      <dt>Gültig bis</dt>
                      <dd className={cn(row.expiresSoon && "font-semibold text-red-800")}>
                        {row.latestApproved.licenseExpiresOn
                          ? formatDay(row.latestApproved.licenseExpiresOn)
                          : "unbefristet"}
                        {row.expiresSoon && " – läuft bald ab"}
                      </dd>
                    </>
                  )}
                </dl>
                {row.missingClasses.length > 0 && (
                  <Notice tone="error">Es fehlen Klassen: {row.missingClasses.join(", ")}</Notice>
                )}
                {reviewable(row) && (
                  <LinkButton href={`/fuehrerschein/pruefen/${row.openCheckId}`}>Fotos prüfen</LinkButton>
                )}
              </li>
            ))}
          </ul>
          <DataTable label="Fahrer (Tabelle)">
            <thead>
              <tr>
                <SortTh label="Person" href={href({ sort: "name" })} direction={dirOf("name")} />
                <Th>Nötige Klassen</Th>
                <Th>Stand</Th>
                <SortTh
                  label="Zuletzt geprüft"
                  href={href({ sort: "geprueft" })}
                  direction={dirOf("geprueft")}
                />
                <SortTh label="Gültig bis" href={href({ sort: "gueltig" })} direction={dirOf("gueltig")} />
                <Th>
                  <span className="sr-only">Aktion</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId}>
                  <Td className="font-semibold">
                    {row.displayName}
                    {!row.active && " (gesperrt)"}
                  </Td>
                  <Td>
                    {row.requiredClasses.join(", ")}
                    {row.missingClasses.length > 0 && (
                      <span className="block font-semibold text-red-800">
                        Es fehlen: {row.missingClasses.join(", ")}
                      </span>
                    )}
                  </Td>
                  <Td>
                    <span
                      className={cn("whitespace-nowrap rounded-lg px-2 py-1 font-semibold", TONE[row.state])}
                    >
                      {row.state === "none" ? "Noch keine Kontrolle" : STATE_LABEL[row.state]}
                    </span>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {row.latestApproved
                      ? `${formatDay(row.latestApproved.checkedOn)} (${row.latestApproved.reviewerName})`
                      : "–"}
                  </Td>
                  <Td className={cn("whitespace-nowrap", row.expiresSoon && "font-semibold text-red-800")}>
                    {row.latestApproved
                      ? row.latestApproved.licenseExpiresOn
                        ? formatDay(row.latestApproved.licenseExpiresOn)
                        : "unbefristet"
                      : "–"}
                    {row.expiresSoon && " (läuft bald ab)"}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {reviewable(row) && (
                      <Link
                        href={`/fuehrerschein/pruefen/${row.openCheckId}`}
                        className="font-semibold text-sky-800 underline"
                      >
                        Fotos prüfen
                      </Link>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          {rows.length === 0 && <p className="text-lg">Kein Eintrag mit diesem Filter.</p>}
        </>
      )}
      <LinkButton variant="secondary" href="/fuehrerschein/nachweis" download>
        PDF-Nachweis herunterladen
      </LinkButton>
    </Page>
  );
}
