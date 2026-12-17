/**
 * Foto aus der Galerie oder der Kamera-App auf dem Handy neu erzeugen: dekodieren (Drehung aus
 * EXIF wird angewendet), auf höchstens 4096 px verkleinern und als neues JPEG speichern. Dabei
 * fallen EXIF und GPS weg (das neue Bild enthält nur Pixel). Läuft im Browser, nichts davon
 * verlässt das Handy vor dem Upload.
 */
export const MAX_PHOTO_SIDE = 4096;
/** Grenze je Foto (gilt auch auf dem Server, `server/uploads.ts`). */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

const QUALITIES = [0.85, 0.7, 0.55];
/** Verkleinerung je weiterem Versuch, falls das JPEG über der Grenze liegt. */
const SHRINK = 0.75;

export interface DecodedPhoto {
  width: number;
  height: number;
  close(): void;
}

export interface PhotoCodec<T extends DecodedPhoto = DecodedPhoto> {
  /** Bild dekodieren, Drehung aus EXIF anwenden (Breite und Höhe sind danach die sichtbaren). */
  decode(source: Blob): Promise<T>;
  /** Neu als JPEG in der gewünschten Größe erzeugen; `null`, wenn das nicht ging. */
  encode(photo: T, width: number, height: number, quality: number): Promise<Blob | null>;
}

export class PhotoError extends Error {
  constructor(readonly reason: "unsupported" | "too-large" | "failed") {
    super(reason);
  }
}

/** Zielgröße: längste Seite höchstens `max`, nie hochskalieren. */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_PHOTO_SIDE,
): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function normalizePhoto<T extends DecodedPhoto>(
  source: Blob,
  codec: PhotoCodec<T> = browserCodec() as unknown as PhotoCodec<T>,
): Promise<Blob> {
  let decoded: T;
  try {
    decoded = await codec.decode(source);
  } catch {
    throw new PhotoError("unsupported");
  }
  try {
    if (!decoded.width || !decoded.height) throw new PhotoError("unsupported");
    let size = fitWithin(decoded.width, decoded.height);
    for (let attempt = 0; attempt < 3; attempt++) {
      for (const quality of QUALITIES) {
        const out = await codec.encode(decoded, size.width, size.height, quality);
        if (!out) throw new PhotoError("failed");
        if (out.size <= MAX_PHOTO_BYTES) return out;
      }
      size = fitWithin(size.width * SHRINK, size.height * SHRINK, MAX_PHOTO_SIDE);
    }
    throw new PhotoError("too-large");
  } finally {
    decoded.close();
  }
}

/** Browser: `createImageBitmap` (Drehung aus EXIF) und Canvas. */
export function browserCodec(): PhotoCodec<ImageBitmap> {
  return {
    decode: (source) => createImageBitmap(source, { imageOrientation: "from-image" }),
    async encode(photo, width, height, quality) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      // Weißer Hintergrund: JPEG kennt keine Transparenz (sonst würden PNGs schwarz).
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(photo, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      // Pixelspeicher sofort freigeben (iPhone begrenzt Canvas-Speicher).
      canvas.width = 0;
      canvas.height = 0;
      return blob;
    },
  };
}

export const PHOTO_ERROR_TEXT: Record<PhotoError["reason"], string> = {
  unsupported: "Dieses Bild kann nicht gelesen werden. Bitte ein Foto im Format JPEG oder PNG wählen.",
  "too-large": "Das Foto ist zu groß. Bitte ein kleineres Foto wählen.",
  failed: "Das Foto konnte nicht bearbeitet werden. Bitte noch einmal versuchen.",
};
