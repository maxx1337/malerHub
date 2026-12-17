import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { NoAccess, Page } from "@/components/page";
import { ApproveForm, RejectForm } from "@/modules/license-check/components/review-forms";
import { LICENSE_CLASSES, MODULE_ID, today } from "@/modules/license-check/domain";
import { reviewData } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Führerschein prüfen – MalerHub" };

const SIDE_LABEL = { front: "Vorderseite", back: "Rückseite" } as const;

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, displayName } = await requireUser();
  if (!can(ctx, "license.review")) return <NoAccess title="Führerschein prüfen" />;
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await reviewData(db(), ctx, id);
  if (!data) notFound();
  const key = signedUrlKey();

  return (
    <Page title="Führerschein prüfen" back={{ href: "/fuehrerschein", label: "Führerscheinkontrolle" }}>
      <p className="text-xl">
        <strong>{data.displayName}</strong> · nötige Klassen: {data.requiredClasses.join(", ")}
      </p>
      {data.photos.length === 0 && <p>Es sind (noch) keine Fotos da.</p>}
      {data.photos.map((photo) => (
        <figure key={photo.id} className="flex flex-col gap-1">
          {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
          <img
            src={signPath(key, `/api/fuehrerschein/fotos/${photo.id}`)}
            alt={`Führerschein ${SIDE_LABEL[photo.side]}`}
            className="w-full rounded-xl border-2 border-neutral-200"
          />
          <figcaption className="text-base text-neutral-700">{SIDE_LABEL[photo.side]}</figcaption>
        </figure>
      ))}
      {data.photos.length === 2 && (
        <ApproveForm
          checkId={data.checkId}
          classes={LICENSE_CLASSES}
          preselected={data.latestApproved?.licenseClasses ?? data.requiredClasses}
          today={today()}
          reviewerName={displayName}
        />
      )}
      <RejectForm checkId={data.checkId} />
    </Page>
  );
}
