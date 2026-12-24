import { MODULE_ID } from "@/modules/announcements/domain";
import { announcementPhotoKey } from "@/modules/announcements/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { protectedPhoto } from "@/server/photo-response";

/** Vorschaubild (480 px) eines Aushangs ausliefern: alle im Betrieb, nur mit Signatur und Anmeldung und solange er gilt. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return protectedPhoto(
    request,
    id,
    async (ctx) => ((await tenantModules(ctx)).includes(MODULE_ID) ? null : 404),
    (ctx) => announcementPhotoKey(db(), ctx, id, "thumb"),
  );
}
