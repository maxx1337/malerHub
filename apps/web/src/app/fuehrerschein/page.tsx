import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, SortTh, Td, Th } from "@/components/data-table";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { MyCheck } from "@/modules/license-check/components/my-check";
import { formatDay, MODULE_ID, STATE_LABEL } from "@/modules/license-check/domain";
import {
  isOverviewFilter,
  isOverviewSort,
  type OverviewSort,
  viewOverview,
} from "@/modules/license-check/overview-view";
import { myCheck, type OverviewRow, overview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Führerscheinkontrolle – MalerHub" };

type SearchParams = Promise<{
  geprueft?: string;
  abgelehnt?: string;
  zeigen?: string;
  sort?: string;
  ab?: string;
}>;

/**
 * Führerscheinkontrolle. Baustelle: eigene Kontrolle (fotografieren). Büro und Geschäftsführung:
 * direkt die Liste aller Fahrer, darüber die eigene Kontrolle, falls gerade etwas zu tun ist.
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

  // Aufgabe des Büros ist die Liste; die eigene Kontrolle steht darunter, oben nur ein Hinweis.
  const ownTodo = mine?.check && mine.check.state !== "submitted";
  return (
    <Page title="Führerscheinkontrolle" back={{ href: "/", label: "Start" }} wide>
      <LiveRefresh topics={["license-check"]} />
      {ownTodo && (
        <Notice tone="warning">
          Auch Ihr eigener Führerschein muss kontrolliert werden.{" "}
          <a href="#mein-fuehrerschein" className="flex min-h-12 w-fit items-center font-semibold underline">
            Jetzt fotografieren
          </a>
        </Notice>
      )}
      <DriverOverview ctx={ctx} params={await searchParams} />
      {own && (
        <section
          className="flex scroll-mt-6 flex-col gap-3"
          id="mein-fuehrerschein"
          aria-labelledby="mein-titel"
        >
          <h2 id="mein-titel" className="text-2xl font-bold">
            Mein Führerschein
          </h2>
          {own}
        </section>
      )}
    </Page>
  );
}

const TONE: Record<OverviewRow["state"], string> = {
  open: "bg-neutral-100 text-neutral-900",
  rejected: "bg-amber-100 text-amber-950",
  submitted: "bg-sky-100 text-sky-950",
  approved: "bg-green-100 text-green-900",
  overdue: "bg-red-100 text-red-900",
  none: "bg-neutral-100 text-neutral-900",
};

const stateText = (row: OverviewRow) =>
  row.state === "none" ? "Noch keine Kontrolle" : STATE_LABEL[row.state];

async function DriverOverview({ ctx, params }: { ctx: TenantContext; params: Awaited<SearchParams> }) {
  const { rows: allRows } = await overview(db(), ctx);
  const mayReview = can(ctx, "license.review");
  const mayManage = can(ctx, "license.manage");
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
    return `/fuehrerschein${qs ? `?${qs}` : ""}`;
  };
  const dirOf = (c: OverviewSort) => (sort === c ? (descending ? "desc" : "asc") : null);

  return (
    <section className="flex flex-col gap-4" aria-labelledby="fahrer">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <h2 id="fahrer" className="text-2xl font-bold">
          Fahrer
        </h2>
        {mayManage && (
          <LinkButton
            variant={allRows.length === 0 ? "primary" : "secondary"}
            href="/fuehrerschein/fahrer"
            className="lg:w-auto"
          >
            Fahrer eintragen und Einstellungen
          </LinkButton>
        )}
      </div>
      {params.geprueft && <Notice tone="success">Geprüft. Die Fotos wurden gelöscht.</Notice>}
      {params.abgelehnt && (
        <Notice tone="success">Abgelehnt. Die Person wird gebeten, neu zu fotografieren.</Notice>
      )}
      {allRows.length === 0 ? (
        <p className="text-lg">
          Noch keine Fahrer eingetragen.
          {mayManage ? " Tragen Sie ein, wer Firmenwagen fährt." : " Das Büro trägt die Fahrer ein."}
        </p>
      ) : (
        <>
          <nav aria-label="Filter" className="flex flex-wrap gap-2">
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
          <ul className="flex flex-col gap-3 lg:hidden" aria-label="Fahrer">
            {rows.map((row) => (
              <li key={row.userId} className="flex flex-col gap-2 rounded-xl border-2 border-neutral-200 p-4">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-lg font-semibold">
                    {row.displayName}
                    {!row.active && " (gesperrt)"}
                  </span>
                  <span className={cn("rounded-full px-3 py-1 text-base font-semibold", TONE[row.state])}>
                    {stateText(row)}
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
                        {row.expiresSoon && ", läuft bald ab"}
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
                      className={cn(
                        "whitespace-nowrap rounded-full px-3 py-1 font-semibold",
                        TONE[row.state],
                      )}
                    >
                      {stateText(row)}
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
          {rows.length === 0 && (
            <p className="text-lg">Gerade gibt es nichts zu tun. Alle Kontrollen sind erledigt.</p>
          )}
          <LinkButton
            variant="secondary"
            href="/fuehrerschein/nachweis"
            download
            className="lg:w-auto lg:self-start"
          >
            PDF-Nachweis herunterladen
          </LinkButton>
        </>
      )}
    </section>
  );
}
