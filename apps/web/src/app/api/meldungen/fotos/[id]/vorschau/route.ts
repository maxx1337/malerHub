import { MODULE_ID } from "@/modules/reports/domain";
import { reportPhotoKey } from "@/modules/reports/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { protectedPhoto } from "@/server/photo-response";

/**
 * Vorschaubild (480 px) einer Meldung ausliefern, bis es erzeugt ist das Original: nur mit gültiger, kurzlebiger Signatur UND angemeldet mit Recht
 * auf die Meldung (eigene; Büro, Geschäftsführung, Admin alle – RLS). Nie im Cache speichern.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return protectedPhoto(
    request,
    id,
    async (ctx) => ((await tenantModules(ctx)).includes(MODULE_ID) ? null : 404),
    (ctx) => reportPhotoKey(db(), ctx, id, "thumb"),
  );
}
