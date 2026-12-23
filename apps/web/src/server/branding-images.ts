import sharp from "sharp";
import { ICON_FILES, ICON_MIN_SIDE, type IconFile, IMAGE_MAX_BYTES } from "@/lib/brand";

/**
 * Bilder des Erscheinungsbilds. `sharp` übernimmt keine Metadaten (EXIF/GPS) ins Ergebnis; SVG und
 * andere Formate werden abgewiesen.
 */
const INPUT = { limitInputPixels: 50_000_000 };
const SOURCE_SIDE = 1024;
const LOGO_BOX = { width: 800, height: 240 };
/** Anteil des Motivs im maskable-Icon: entspricht dem Kreis der Vorschau. */
const MASKABLE_SCALE = 0.8;

export type ImageProblem = "too_large" | "format" | "too_small";

export class BrandingImageError extends Error {
  constructor(readonly problem: ImageProblem) {
    super(problem);
    this.name = "BrandingImageError";
  }
}

/** Ausschnitt des Symbols: `zoom` ab 1, `x`/`y` Lage im Spielraum (0 links/oben, 0.5 Mitte). */
export interface Crop {
  zoom: number;
  x: number;
  y: number;
}

/** Prüft Größe und Format, dreht nach EXIF und liefert ein PNG mit den sichtbaren Maßen. */
async function readImage(data: Uint8Array) {
  if (data.length > IMAGE_MAX_BYTES) throw new BrandingImageError("too_large");
  try {
    const { format } = await sharp(data, INPUT).metadata();
    if (!format || !["png", "jpeg", "webp"].includes(format)) throw new BrandingImageError("format");
    return await sharp(data, INPUT).rotate().png().toBuffer({ resolveWithObject: true });
  } catch (error) {
    if (error instanceof BrandingImageError) throw error;
    throw new BrandingImageError("format");
  }
}

/**
 * Quadratischer Ausschnitt (mit Transparenz) als Vorlage für alle Größen. Wird aufbewahrt, damit
 * eine neue Hintergrundfarbe ohne neues Hochladen wirkt.
 */
export async function iconSource(data: Uint8Array, crop: Crop): Promise<Uint8Array> {
  const { data: image, info } = await readImage(data);
  const shortSide = Math.min(info.width, info.height);
  if (shortSide < ICON_MIN_SIDE) throw new BrandingImageError("too_small");
  const side = Math.max(1, Math.round(shortSide / Math.max(1, crop.zoom)));
  const offset = (space: number, at: number) => Math.round(space * Math.min(1, Math.max(0, at)));
  return sharp(image)
    .extract({
      left: offset(info.width - side, crop.x),
      top: offset(info.height - side, crop.y),
      width: side,
      height: side,
    })
    .resize(SOURCE_SIDE, SOURCE_SIDE)
    .png()
    .toBuffer();
}

/** Alle Icon-Größen, deckend auf der Hintergrundfarbe (iPhone macht Transparenz schwarz). */
export async function renderIcons(
  source: Uint8Array,
  background: string,
): Promise<Record<IconFile, Uint8Array>> {
  const render = async (size: number, scale: number) => {
    const inner = Math.round(size * scale);
    const motif = await sharp(source).resize(inner, inner).png().toBuffer();
    const flat = await sharp({ create: { width: size, height: size, channels: 3, background } })
      .composite([{ input: motif, gravity: "center" }])
      .png()
      .toBuffer();
    // Eigener Schritt: `composite` legt wieder einen Alphakanal an.
    return sharp(flat).removeAlpha().png().toBuffer();
  };
  const icons = {} as Record<IconFile, Uint8Array>;
  for (const file of ICON_FILES) {
    const size = Number(/-(\d+)\.png$/.exec(file)?.[1]);
    icons[file] = await render(size, file.startsWith("maskable") ? MASKABLE_SCALE : 1);
  }
  return icons;
}

/** Breites Logo, höchstens 800 × 240, Transparenz bleibt. */
export async function renderLogo(data: Uint8Array) {
  const { data: image } = await readImage(data);
  const out = await sharp(image)
    .resize({ ...LOGO_BOX, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height };
}
