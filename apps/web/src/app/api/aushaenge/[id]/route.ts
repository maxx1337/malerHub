import * as z from "zod";
import { deleteFiles } from "@/modules/announcements/files";
import { updateAnnouncement } from "@/modules/announcements/service";
import { handlePhotoUpload } from "@/modules/announcements/upload";
import { db } from "@/server/db";
import { triggerAnnouncementsRun } from "@/server/jobs";
import { fileStorage } from "@/server/storage";

/**
 * Aushang mit neuem Bild speichern. Direkt vom Formular (nicht über die Outbox): Bearbeiten geht nur
 * mit Netz, und wer abbricht, soll später nichts mehr ändern.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  return handlePhotoUpload(
    request,
    ({ ctx, fields, input, upload }) =>
      updateAnnouncement(db(), ctx, id, input, {
        revision: Number(fields.revision),
        photo: { action: "replace", ...upload },
        reannounce: fields.reannounce === "on",
      }),
    async ({ removedFiles }, fields) => {
      await deleteFiles(fileStorage(), removedFiles);
      if (fields.reannounce === "on") await triggerAnnouncementsRun();
    },
  );
}
