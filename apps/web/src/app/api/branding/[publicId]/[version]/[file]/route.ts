import { z } from "zod";
import { ICON_FILES, LOGO_FILE } from "@/lib/brand";
import { publicBranding } from "@/server/auth";
import { brandingKey } from "@/server/branding";
import { fileStorage } from "@/server/storage";

/**
 * Symbol und Logo eines Betriebs, ohne Anmeldung (Startbildschirm, Anmeldeseite). Nur die aktuelle
 * Version; die Adresse ändert sich mit jedem neuen Bild und darf deshalb dauerhaft im Cache liegen.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ publicId: string; version: string; file: string }> },
) {
  const { publicId, version, file } = await params;
  const notFound = () => new Response(null, { status: 404 });
  if (!z.uuid().safeParse(publicId).success) return notFound();
  const row = await publicBranding({ publicId });
  const current =
    file === LOGO_FILE
      ? row?.logoVersion
      : (ICON_FILES as readonly string[]).includes(file)
        ? row?.iconVersion
        : null;
  if (!row || !current || current !== version) return notFound();
  const data = await fileStorage().get(brandingKey(row.tenantId, version, file));
  if (!data) return notFound();
  return new Response(data as BodyInit, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
