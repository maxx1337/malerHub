import * as z from "zod";

/** Reine Fachlogik der Aushänge (ohne Datenbank, auch im Browser nutzbar). */
export const MODULE_ID = "announcements";

/** Eingang in `inbox_reads`: „neu“ ist, was nach dem letzten Ansehen der Liste kam. */
export const ANNOUNCEMENTS_INBOX = "announcements";

export const MAX_TITLE_LENGTH = 120;
export const MAX_BODY_LENGTH = 4000;

/** Heutiges Datum in Deutschland (YYYY-MM-DD), wie die Löschregel in der Datenbank. */
export function berlinDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
}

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
