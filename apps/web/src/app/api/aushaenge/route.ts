import { createAnnouncementWithPhoto } from "@/modules/announcements/service";
import { handlePhotoUpload } from "@/modules/announcements/upload";
import { db } from "@/server/db";
import { triggerAnnouncementsRun } from "@/server/jobs";

/** Neuer Aushang mit Bild aus der Outbox. Text und Bild erscheinen zusammen oder gar nicht. */
export function POST(request: Request) {
  return handlePhotoUpload(
    request,
    ({ ctx, input, upload }) => createAnnouncementWithPhoto(db(), ctx, input, upload),
    () => triggerAnnouncementsRun(),
  );
}
