import { berlinDay } from "@malerhub/shared/berlin";
import * as z from "zod";

/** Reine Fachlogik der Aushänge (ohne Datenbank, auch im Browser nutzbar). */
export const MODULE_ID = "announcements";

/** Eingang in `inbox_reads`: „neu“ ist, was nach dem letzten Ansehen der Liste kam. */
export const ANNOUNCEMENTS_INBOX = "announcements";

export const MAX_TITLE_LENGTH = 120;
export const MAX_BODY_LENGTH = 4000;
export const MAX_ALT_LENGTH = 300;

export type PhotoVariant = "photo" | "thumb";
export const photoPath = (photoId: string, variant: PhotoVariant) =>
  `/api/aushaenge/fotos/${photoId}${variant === "thumb" ? "/vorschau" : ""}`;

/** Heutiges Datum in Deutschland (YYYY-MM-DD), wie die Löschregel in der Datenbank. */
export { berlinDay };

/** Gilt der Aushang heute noch? Ohne Ablaufdatum immer. */
export const isCurrent = (expiresOn: string | null, day: string) => expiresOn === null || expiresOn >= day;

export const announcementInput = z.object({
  title: z.string().trim().min(1, "Bitte eine Überschrift eingeben.").max(MAX_TITLE_LENGTH),
  // Formulare senden Zeilenumbrüche als \r\n, das Textfeld zählt sie als ein Zeichen.
  body: z
    .string()
    .overwrite((text) => text.replace(/\r\n/g, "\n"))
    .trim()
    .min(1, "Bitte einen Text eingeben.")
    .max(MAX_BODY_LENGTH, `Der Text ist zu lang (höchstens ${MAX_BODY_LENGTH} Zeichen).`),
  pinned: z.boolean(),
  expiresOn: z.iso.date().nullable(),
});
export type AnnouncementInput = z.infer<typeof announcementInput>;

export const photoAltInput = z
  .string()
  .trim()
  .min(1, "Bitte beschreiben, was auf dem Bild zu sehen ist.")
  .max(MAX_ALT_LENGTH, `Die Bildbeschreibung ist zu lang (höchstens ${MAX_ALT_LENGTH} Zeichen).`);

/** Formularfelder (Server Action und Upload) in die Eingabe der Fachlogik übersetzen. */
export function fieldsToInput(field: (name: string) => string | undefined) {
  return {
    title: field("title") ?? "",
    body: field("body") ?? "",
    pinned: field("pinned") === "on",
    expiresOn: field("expiresOn") || null,
    photoAlt: field("photoAlt") ?? "",
  };
}
