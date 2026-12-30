import { can } from "@malerhub/auth";
import { MODULE_ID } from "@/modules/license-check/domain";
import { licensePhotoStore } from "@/modules/license-check/photo-store";
import { photoForReview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { serverEnv } from "@/server/env";
import { tenantModules } from "@/server/modules";
import { protectedPhoto } from "@/server/photo-response";
import { fileStorage } from "@/server/storage";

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
    async (ctx, storageKey) =>
      (await licensePhotoStore(fileStorage(), serverEnv().DATA_ENCRYPTION_KEY)?.get(
        ctx.tenantId,
        storageKey,
      )) ?? null,
  );
}
