import sharp from "sharp";
import { MAX_SIGNATURE_CHARS } from "./domain";

/**
 * Unterschriftsbild neu erzeugen: nur lesbare PNG mit sichtbarer Linie, verkleinert und ohne
 * Zusatzangaben. `null`, wenn das Bild leer oder unbrauchbar ist.
 */
export async function cleanSignature(png: string): Promise<string | null> {
  try {
    const image = sharp(Buffer.from(png, "base64"), { limitInputPixels: 4_000_000 }).flatten({
      background: "#ffffff",
    });
    const flat = await image
      .resize({ width: 800, height: 300, fit: "inside", withoutEnlargement: true })
      .greyscale()
      .png({ compressionLevel: 9 })
      .toBuffer();
    const { channels } = await sharp(flat).stats();
    if (!channels[0] || channels[0].max - channels[0].min < 64) return null;
    const result = flat.toString("base64");
    return result.length <= MAX_SIGNATURE_CHARS ? result : null;
  } catch {
    return null;
  }
}
