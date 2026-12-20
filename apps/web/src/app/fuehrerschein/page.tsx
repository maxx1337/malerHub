import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, RowTh, SortTh, Td, Th } from "@/components/data-table";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import { MyCheck } from "@/modules/license-check/components/my-check";
import { formatDay, MODULE_ID, STATE_LABEL } from "@/modules/license-check/domain";
import { isOverviewFilter, OVERVIEW_SORTS, viewOverview } from "@/modules/license-check/overview-view";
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
  open: "bg-surface-2 text-fg",
  rejected: "bg-warning-subtle text-fg",
  submitted: "bg-accent-subtle text-fg",
  approved: "bg-success-subtle text-success",
  overdue: "bg-danger-subtle text-danger",
  none: "bg-surface-2 text-fg",
};

const stateText = (row: OverviewRow) =>
  row.state === "none" ? "Noch keine Kontrolle" : STATE_LABEL[row.state];

async function DriverOverview({ ctx, params }: { ctx: TenantContext; params: Awaited<SearchParams> }) {
  const { rows: allRows } = await overview(db(), ctx);
  const mayReview = can(ctx, "license.review");
  const mayManage = can(ctx, "license.manage");
  const filter = isOverviewFilter(params.zeigen) ? params.zeigen : "alle";
  const sorting = readSort(params, OVERVIEW_SORTS, { sort: "name", descending: false });
  const rows = viewOverview(allRows, { filter, ...sorting });
  const needing = viewOverview(allRows, { filter: "handeln" }).length;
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
    <section className="flex flex-col gap-4" aria-labelledby="fahrer">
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
                href={filterHref(value)}
                aria-current={filter === value ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center rounded-xl border-2 px-4 text-base font-semibold",
                  filter === value
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong hover:bg-surface-2",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
          <ul className="flex flex-col gap-3 xl:hidden" aria-label="Fahrer">
            {rows.map((row) => (
              <li key={row.userId} className="flex flex-col gap-2 rounded-xl border-2 border-line p-4">
                {/* Passt beides nicht in eine Zeile, rutscht der Stand darunter statt den Namen zu brechen. */}
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                  <span className="text-lg font-semibold">
                    {row.displayName}
                    {!row.active && " (gesperrt)"}
                  </span>
                  <span className={cn("rounded-full px-3 py-1 text-base font-semibold", TONE[row.state])}>
                    {stateText(row)}
                  </span>
                </div>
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
                      <dd className={cn(row.expiresSoon && "font-semibold text-danger")}>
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
                  </RowTh>
                  <Td>
                    {row.requiredClasses.join(", ")}
                    {row.missingClasses.length > 0 && (
                      <span className="block font-semibold text-danger">
                        Es fehlen: {row.missingClasses.join(", ")}
                      </span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {/* Kurzer, einzeiliger Chip; der Zusatz steht darunter wie „von …“ (Breite bei 1280 px). */}
                    <span className={cn("rounded-full px-3 py-1 font-semibold", TONE[row.state])}>
                      {row.state === "rejected" ? "Abgelehnt" : stateText(row)}
                    </span>
                    {row.state === "rejected" && (
                      <span className="mt-1 block text-muted">neue Fotos nötig</span>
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
                    {row.expiresSoon && <span className="block">läuft bald ab</span>}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {reviewable(row) && (
                      <Link
                        href={`/fuehrerschein/pruefen/${row.openCheckId}`}
                        className="font-semibold text-accent underline"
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
