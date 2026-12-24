import sharp from "sharp";
import { MAX_PHOTO_BYTES, MAX_PHOTO_SIDE } from "@/lib/photo-normalize";
import { makeThumbnail } from "./thumbnail";

export interface JpegImages {
  photo: Uint8Array;
  thumb: Uint8Array;
}

/**
 * Hochgeladenes JPEG vollständig prüfen und neu erzeugen: Format, Maße, ganz lesbar, Drehung aus EXIF
 * angewendet, ohne Metadaten (`sharp` übernimmt keine), dazu das Vorschaubild. Verlässt sich nicht
 * darauf, dass die App das Bild schon bereinigt hat. Sonst der passende Status: 415 kein lesbares
 * JPEG, 413 zu groß.
 */
export async function rebuildJpeg(upload: Uint8Array): Promise<JpegImages | 413 | 415> {
  try {
    const { format, width, height } = await sharp(upload).metadata();
    if (format !== "jpeg") return 415;
    if (Math.max(width, height) > MAX_PHOTO_SIDE) return 413;
    const photo = new Uint8Array(await sharp(upload).rotate().jpeg({ quality: 85 }).toBuffer());
    if (photo.length > MAX_PHOTO_BYTES) return 413;
    return { photo, thumb: await makeThumbnail(photo) };
  } catch {
    return 415;
  }
}
