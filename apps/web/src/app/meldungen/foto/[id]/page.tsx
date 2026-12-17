import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Page } from "@/components/page";
import { ZoomablePhoto } from "@/modules/reports/components/zoomable-photo";
import { MODULE_ID } from "@/modules/reports/domain";
import { reportPhotoKey } from "@/modules/reports/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Foto zur Meldung – MalerHub" };

/** Detailansicht: Originalfoto einer Meldung mit Zoom (die Liste zeigt nur das Vorschaubild). */
export default async function ReportPhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  // Berechtigung und Protokoll wie beim Ausliefern des Bildes (RLS: eigene, Büro alle).
  if (!(await reportPhotoKey(db(), ctx, id))) notFound();
  const back = can(ctx, "reports.view")
    ? { href: "/meldungen/alle", label: "Meldungen" }
    : { href: "/meldungen", label: "Meldungen" };

  return (
    <Page title="Foto zur Meldung" back={back}>
      <ZoomablePhoto src={signPath(signedUrlKey(), `/api/meldungen/fotos/${id}`)} alt="Foto zur Meldung" />
    </Page>
  );
}
