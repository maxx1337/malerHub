import { can } from "@malerhub/auth";
import { z } from "zod";
import { MODULE_ID } from "@/modules/license-check/domain";
import { photoForReview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";
import { fileStorage, signedUrlKey } from "@/server/storage";
import { verifySignedPath } from "@/server/storage/signed-url";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/**
 * Foto zur Prüfung ausliefern: nur mit gültiger, kurzlebiger Signatur (erzeugt auf der Prüfseite)
 * UND angemeldet mit Prüfrecht (Admin/Büro). Nie im Cache speichern.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  if (!z.uuid().safeParse(id).success || !verifySignedPath(signedUrlKey(), url.pathname, url.searchParams)) {
    return new Response(null, { status: 403, headers: NO_STORE });
  }
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401, headers: NO_STORE });
  if (!can(user.ctx, "license.review") || !(await tenantModules(user.ctx)).includes(MODULE_ID)) {
    return new Response(null, { status: 403, headers: NO_STORE });
  }
  const key = await photoForReview(db(), user.ctx, id);
  const data = key ? await fileStorage().get(key) : null;
  if (!data) return new Response(null, { status: 404, headers: NO_STORE });
  return new Response(data as BodyInit, {
    headers: { ...NO_STORE, "Content-Type": "image/jpeg", "Content-Disposition": "inline" },
  });
}
