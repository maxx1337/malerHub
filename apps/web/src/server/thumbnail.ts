import sharp from "sharp";

/** Längste Seite des Vorschaubilds in Listen. */
export const THUMB_SIDE = 480;

/**
 * Vorschaubild aus einem Foto: Drehung aus EXIF anwenden, auf höchstens `THUMB_SIDE` verkleinern,
 * als JPEG ausgeben. `sharp` übernimmt keine Metadaten (EXIF/GPS) ins Ergebnis.
 */
export async function makeThumbnail(photo: Uint8Array): Promise<Uint8Array> {
  const out = await sharp(photo, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(out);
}
