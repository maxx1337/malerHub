import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ContainerQuery, ListRow } from "@/components/list-detail";
import { NoAccess, Page } from "@/components/page";
import { cn } from "@/lib/utils";
import { PhotoReview } from "@/modules/license-check/components/photo-review";
import { ApproveForm, RequestPhotos } from "@/modules/license-check/components/review-forms";
import { StateChip } from "@/modules/license-check/components/state-chip";
import { LICENSE_CLASSES, MODULE_ID, today } from "@/modules/license-check/domain";
import {
  attentionReasons,
  chipState,
  needsAttention,
  stateReason,
  viewOverview,
} from "@/modules/license-check/overview-view";
import { type OverviewRow, overview, reviewData } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Führerschein prüfen – MalerHub" };

/**
 * Fotoprüfung. Handy: Detailansicht mit Umschalter Vorder-/Rückseite. Tablet quer und Rechner (ab
 * 800 px Containerbreite): links die Fahrer mit Handlungsbedarf (die geprüfte Person ausgewählt),
 * rechts beide Fotos nebeneinander und die Prüfung.
 */
export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, displayName } = await requireUser();
  if (!can(ctx, "license.review")) return <NoAccess title="Führerschein prüfen" />;
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await reviewData(db(), ctx, id);
  if (!data) notFound();
  const key = signedUrlKey();
  const drivers = can(ctx, "license.view") ? await driverList(ctx) : null;

  return (
    <Page title="Führerschein prüfen" back={{ href: "/fuehrerschein", label: "Führerscheinkontrolle" }} wide>
      <ContainerQuery>
        <div
          className={cn(
            "grid items-start gap-6",
            drivers && "@min-[800px]:grid-cols-[minmax(13rem,16rem)_minmax(0,1fr)]",
          )}
        >
          {drivers && (
            <nav
              aria-label="Fahrer mit Handlungsbedarf"
              className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] flex-col gap-2 overflow-y-auto @min-[800px]:flex"
            >
              <h2 className="text-lg font-bold">Handlungsbedarf ({drivers.length})</h2>
              <ul className="flex flex-col gap-2">
                {drivers.map((row) => (
                  <DriverEntry key={row.userId} row={row} selfId={ctx.userId} currentCheckId={data.checkId} />
                ))}
              </ul>
            </nav>
          )}
          <section aria-labelledby="pruef-person" className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-col gap-1">
              <h2 id="pruef-person" className="text-2xl font-bold">
                {data.displayName}
              </h2>
              <p className="text-lg">Nötige Klassen: {data.requiredClasses.join(", ")}</p>
            </div>
            <PhotoReview
              photos={data.photos.map((photo) => ({
                side: photo.side,
                src: signPath(key, `/api/fuehrerschein/fotos/${photo.id}`),
              }))}
            />
            {data.photos.length === 2 ? (
              <ApproveForm
                checkId={data.checkId}
                classes={LICENSE_CLASSES}
                required={data.requiredClasses}
                preselected={data.latestApproved?.licenseClasses ?? data.requiredClasses}
                today={today()}
                reviewerName={displayName}
              />
            ) : (
              <p className="text-lg">Bestätigen geht, sobald beide Fotos da sind.</p>
            )}
            <RequestPhotos checkId={data.checkId} personName={data.displayName} />
          </section>
        </div>
      </ContainerQuery>
    </Page>
  );
}

async function driverList(ctx: TenantContext): Promise<OverviewRow[]> {
  const { rows } = await overview(db(), ctx);
  return viewOverview(rows.filter(needsAttention), { sort: "name" });
}

/** Eintrag links: eingereichte Kontrollen anderer sind wählbar, die übrigen nur zur Übersicht. */
function DriverEntry({
  row,
  selfId,
  currentCheckId,
}: {
  row: OverviewRow;
  selfId: string;
  currentCheckId: string;
}) {
  const reasons = [stateReason(row), ...attentionReasons(row)].filter((r): r is string => r !== null);
  const content = (
    <>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{row.displayName}</span>
        <StateChip state={chipState(row)} attention={needsAttention(row)} short />
      </span>
      {reasons.length > 0 && <span className="text-base text-muted">{reasons.join(" · ")}</span>}
    </>
  );
  if (row.state === "submitted" && row.openCheckId && row.userId !== selfId) {
    return (
      <ListRow
        href={`/fuehrerschein/pruefen/${row.openCheckId}`}
        selected={row.openCheckId === currentCheckId}
      >
        {content}
      </ListRow>
    );
  }
  return <li className="flex flex-col gap-1 rounded-xl border border-line p-3">{content}</li>;
}
