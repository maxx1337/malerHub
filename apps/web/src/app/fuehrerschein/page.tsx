import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, RowTh, SortTh, Td, Th } from "@/components/data-table";
import { FilterTabs } from "@/components/filter-tabs";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { actionLink, card } from "@/lib/card";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import { MyCheck } from "@/modules/license-check/components/my-check";
import { OwnSummary, Reasons } from "@/modules/license-check/components/own-summary";
import { StateChip } from "@/modules/license-check/components/state-chip";
import { formatDay, MODULE_ID, today } from "@/modules/license-check/domain";
import {
  attentionReasons,
  chipState,
  isOverviewFilter,
  needsAttention,
  OVERVIEW_SORTS,
  stateReason,
  viewOverview,
} from "@/modules/license-check/overview-view";
import { myCheck, type OverviewRow, overview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { serverEnv } from "@/server/env";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Führerscheinkontrolle" };

type SearchParams = Promise<{
  geprueft?: string;
  abgelehnt?: string;
  zeigen?: string;
  sort?: string;
  ab?: string;
}>;

/**
 * Führerscheinkontrolle. Baustelle: eigene Kontrolle (fotografieren). Büro und Geschäftsführung:
 * oben der eigene Stand (ohne Scrollen sichtbar), darunter die Liste aller Fahrer mit dem konkreten
 * Grund am Namen; fotografiert wird unter der Liste.
 */
export default async function LicenseCheckPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const mine = await myCheck(db(), ctx);
  const mayView = can(ctx, "license.view");

  const own = mine && (
    <MyCheck
      ownerId={ctx.userId}
      check={mine.check}
      latestApproved={mine.latestApproved}
      expiresSoon={mine.expiresSoon}
      uploadsBlocked={!serverEnv().DATA_ENCRYPTION_KEY}
    />
  );

  if (!mayView) {
    return (
      <Page title="Führerscheinkontrolle" back={{ href: "/", label: "Start" }}>
        <LiveRefresh topics={["license-check"]} />
        {own ?? (
          <p className="text-lg">
            Sie sind nicht als Fahrerin oder Fahrer eingetragen. Das Büro trägt Sie ein, wenn Sie Firmenwagen
            fahren.
          </p>
        )}
      </Page>
    );
  }

  // Eigener Stand oben als kurze Karte; die Kamera braucht Platz und steht unter der Liste.
  const ownTodo = mine?.check != null && mine.check.state !== "submitted";
  return (
    <Page title="Führerscheinkontrolle" back={{ href: "/", label: "Start" }} wide>
      <LiveRefresh topics={["license-check"]} />
      {mine && <OwnSummary mine={mine} targetId="mein-fuehrerschein" />}
      <DriverOverview ctx={ctx} params={await searchParams} />
      {ownTodo && (
        <section
          className="flex scroll-mt-6 flex-col gap-3"
          id="mein-fuehrerschein"
          aria-labelledby="mein-titel"
        >
          <h2 id="mein-titel" className="text-2xl font-bold">
            Mein Führerschein fotografieren
          </h2>
          {own}
        </section>
      )}
    </Page>
  );
}

async function DriverOverview({ ctx, params }: { ctx: TenantContext; params: Awaited<SearchParams> }) {
  const { rows: allRows } = await overview(db(), ctx);
  const mayReview = can(ctx, "license.review");
  const mayManage = can(ctx, "license.manage");
  const filter = isOverviewFilter(params.zeigen) ? params.zeigen : "alle";
  const sorting = readSort(params, OVERVIEW_SORTS, { sort: "name", descending: false });
  const rows = viewOverview(allRows, { filter, ...sorting });
  const needing = viewOverview(allRows, { filter: "handeln" }).length;
  const day = today();
  const reviewable = (row: OverviewRow) =>
    mayReview && row.state === "submitted" && row.openCheckId !== null && row.userId !== ctx.userId;

  // Filter behalten die Sortierung, Spaltenköpfe den Filter.
  const filterHref = (zeigen: string) => {
    const q = new URLSearchParams();
    if (zeigen !== "alle") q.set("zeigen", zeigen);
    if (params.sort && sorting.sort) q.set("sort", sorting.sort);
    if (sorting.descending) q.set("ab", "1");
    const qs = q.toString();
    return `/fuehrerschein${qs ? `?${qs}` : ""}`;
  };
  const col = (label: string, column: (typeof OVERVIEW_SORTS)[number]) => (
    <SortTh
      label={label}
      {...sortLink("/fuehrerschein", { zeigen: filter === "alle" ? undefined : filter }, sorting, column)}
    />
  );

  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6" aria-labelledby="fahrer">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <h2 id="fahrer" className="text-2xl font-bold">
          Fahrer
        </h2>
        {mayManage && (
          <LinkButton
            variant={allRows.length === 0 ? "primary" : "secondary"}
            href="/fuehrerschein/fahrer"
            className="xl:w-auto"
          >
            Fahrer eintragen und Einstellungen
          </LinkButton>
        )}
      </div>
      {params.geprueft && <Notice tone="success">Geprüft. Die Fotos wurden gelöscht.</Notice>}
      {params.abgelehnt && (
        <Notice tone="success">Neue Fotos angefordert. Die Person bekommt Bescheid.</Notice>
      )}
      {allRows.length === 0 ? (
        <p className="text-lg">
          Noch keine Fahrer eingetragen.
          {mayManage ? " Tragen Sie ein, wer Firmenwagen fährt." : " Das Büro trägt die Fahrer ein."}
        </p>
      ) : (
        <>
          <FilterTabs
            label="Filter"
            active={filter}
            items={[
              { id: "alle", label: "Alle", count: allRows.length, href: filterHref("alle") },
              { id: "handeln", label: "Handlungsbedarf", count: needing, href: filterHref("handeln") },
            ]}
          />
          <ul className="flex flex-col gap-3 xl:hidden" aria-label="Fahrer">
            {rows.map((row) => (
              <li key={row.userId} className={cn(card, "flex min-w-0 flex-col gap-3 break-words p-4")}>
                {/* Passt beides nicht in eine Zeile, rutscht der Stand darunter statt den Namen zu brechen. */}
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <span className="text-lg font-semibold">
                      {row.displayName}
                      {!row.active && " (gesperrt)"}
                    </span>
                    <StateChip state={chipState(row, day)} attention={needsAttention(row)} />
                  </div>
                  {/* Der konkrete Grund steht direkt beim Namen, nicht erst unten in der Karte. */}
                  {stateReason(row) && <p className="text-base">{stateReason(row)}</p>}
                  <Reasons reasons={attentionReasons(row, day)} />
                </div>
                {reviewable(row) && (
                  <LinkButton href={`/fuehrerschein/pruefen/${row.openCheckId}`}>Fotos prüfen</LinkButton>
                )}
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-base text-fg">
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
                      <dd>
                        {row.latestApproved.licenseExpiresOn
                          ? formatDay(row.latestApproved.licenseExpiresOn)
                          : "unbefristet"}
                      </dd>
                    </>
                  )}
                </dl>
              </li>
            ))}
          </ul>
          <DataTable label="Fahrer (Tabelle)" className="@max-[800px]:[&_tr>*:nth-child(6)]:hidden">
            <thead>
              <tr>
                {col("Person", "name")}
                {col("Nötige Klassen", "klassen")}
                {col("Stand", "stand")}
                {col("Zuletzt geprüft", "geprueft")}
                {col("Gültig bis", "gueltig")}
                <Th unsortable="Aktionsspalte">Aktion</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId}>
                  <RowTh>
                    {row.displayName}
                    {!row.active && " (gesperrt)"}
                    {reviewable(row) && (
                      <Link
                        href={`/fuehrerschein/pruefen/${row.openCheckId}`}
                        className={cn(actionLink, "flex text-base @min-[800px]:hidden")}
                      >
                        Fotos prüfen
                      </Link>
                    )}
                  </RowTh>
                  <Td>
                    {row.requiredClasses.join(", ")}
                    {row.missingClasses.length > 0 && (
                      <span className="block font-semibold text-danger">
                        Es fehlen: {row.missingClasses.join(", ")}
                      </span>
                    )}
                  </Td>
                  <Td>
                    {/* Kurzer, einzeiliger Chip; der Zusatz steht darunter wie „von …“ (Breite bei 1280 px). */}
                    <StateChip state={chipState(row, day)} attention={needsAttention(row)} short />
                    {row.state === "rejected" && (
                      <span className="mt-1 block text-muted">neue Fotos nötig</span>
                    )}
                    {stateReason(row) && (
                      <span className="mt-1 block max-w-56 whitespace-normal text-muted">
                        {stateReason(row)}
                      </span>
                    )}
                  </Td>
                  {/* Zusätze in eigener Zeile, damit die Tabelle neben der Seitenleiste (1280 px) passt. */}
                  <Td className="whitespace-nowrap">
                    {row.latestApproved ? (
                      <>
                        {formatDay(row.latestApproved.checkedOn)}
                        <span className="block text-muted">von {row.latestApproved.reviewerName}</span>
                      </>
                    ) : (
                      "–"
                    )}
                  </Td>
                  <Td className={cn("whitespace-nowrap", row.expiresSoon && "font-semibold text-danger")}>
                    {row.latestApproved
                      ? row.latestApproved.licenseExpiresOn
                        ? formatDay(row.latestApproved.licenseExpiresOn)
                        : "unbefristet"
                      : "–"}
                    {row.expiresSoon && (
                      <span className="block">
                        {(row.latestApproved?.licenseExpiresOn ?? day) < day ? "abgelaufen" : "läuft bald ab"}
                      </span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {reviewable(row) && (
                      <Link
                        href={`/fuehrerschein/pruefen/${row.openCheckId}`}
                        className={cn(actionLink, "text-base")}
                      >
                        Fotos prüfen
                      </Link>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          {rows.length === 0 && (
            <p className="text-lg">Gerade gibt es nichts zu tun. Alle Kontrollen sind erledigt.</p>
          )}
          <LinkButton
            variant="secondary"
            href="/fuehrerschein/nachweis"
            download
            className="xl:w-auto xl:self-start"
          >
            PDF-Nachweis herunterladen
          </LinkButton>
        </>
      )}
    </section>
  );
}
