import { can } from "@malerhub/auth";
import { MODULE_ID } from "@/modules/license-check/domain";
import { photoForReview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { protectedPhoto } from "@/server/photo-response";

/**
 * Foto zur Prüfung ausliefern: nur mit gültiger, kurzlebiger Signatur (erzeugt auf der Prüfseite)
 * UND angemeldet mit Prüfrecht (Admin/Büro). Nie im Cache speichern.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return protectedPhoto(
    request,
    id,
    async (ctx) =>
      can(ctx, "license.review") && (await tenantModules(ctx)).includes(MODULE_ID) ? null : 403,
    (ctx) => photoForReview(db(), ctx, id),
  );
}
