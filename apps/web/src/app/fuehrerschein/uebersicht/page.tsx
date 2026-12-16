import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatDay, MODULE_ID, STATE_LABEL } from "@/modules/license-check/domain";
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
  searchParams: Promise<{ geprueft?: string; abgelehnt?: string }>;
}) {
  const { ctx } = await requirePermission("license.view");
  await requireModule(ctx, MODULE_ID);
  const [{ rows }, params] = await Promise.all([overview(db(), ctx), searchParams]);
  const mayReview = can(ctx, "license.review");

  return (
    <Page title="Führerscheine">
      <LiveRefresh topics={["license-check"]} />
      <Link href="/fuehrerschein" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      {params.geprueft && <Notice tone="success">Geprüft. Die Fotos wurden gelöscht.</Notice>}
      {params.abgelehnt && (
        <Notice tone="success">Abgelehnt. Die Person wird gebeten, neu zu fotografieren.</Notice>
      )}
      {rows.length === 0 ? (
        <p className="text-lg">Noch keine Fahrer eingetragen.</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Fahrer">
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
              {mayReview && row.state === "submitted" && row.openCheckId && row.userId !== ctx.userId && (
                <LinkButton href={`/fuehrerschein/pruefen/${row.openCheckId}`}>Fotos prüfen</LinkButton>
              )}
            </li>
          ))}
        </ul>
      )}
      <LinkButton variant="secondary" href="/fuehrerschein/nachweis" download>
        PDF-Nachweis herunterladen
      </LinkButton>
    </Page>
  );
}
