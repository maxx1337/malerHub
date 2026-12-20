import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import {
  type DecodedPhoto,
  fitWithin,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_SIDE,
  normalizePhoto,
  type PhotoCodec,
  PhotoError,
  stripJpegMetadata,
} from "./photo-normalize";

interface FakeDecoded extends DecodedPhoto {
  closed: boolean;
}

function segment(marker: number, payload: string | Uint8Array): number[] {
  const data = typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
  const length = data.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...data];
}

/**
 * Kleinstes „JPEG“ wie aus Safaris Canvas: SOI, EXIF-Block (APP1), dann Scan mit Bilddaten.
 * Nach dem Bereinigen ist es genau `size` Bytes groß.
 */
function fakeJpeg(size: number): Uint8Array {
  const exif = segment(0xe1, "Exif\0\0Make Testgeraet GPS");
  const scan = new Uint8Array(size - 2);
  scan.set([0xff, 0xda]);
  return new Uint8Array([0xff, 0xd8, ...exif, ...scan]);
}

/** Codec ohne Browser: das Ergebnis trägt wie in Safari einen EXIF-Block. */
function fakeCodec(opts: {
  width: number;
  height: number;
  /** Größe des Ergebnisses je (Seite, Qualität). */
  size?: (width: number, quality: number) => number;
  decodeFails?: boolean;
}) {
  const calls: { width: number; height: number; quality: number }[] = [];
  const decoded: FakeDecoded = {
    width: opts.width,
    height: opts.height,
    closed: false,
    close() {
      this.closed = true;
    },
  };
  const codec: PhotoCodec<FakeDecoded> = {
    decode: async () => {
      if (opts.decodeFails) throw new Error("kein Bild");
      return decoded;
    },
    encode: async (_photo, width, height, quality) => {
      calls.push({ width, height, quality });
      return new Blob([fakeJpeg(opts.size?.(width, quality) ?? 100) as Uint8Array<ArrayBuffer>], {
        type: "image/jpeg",
      });
    },
  };
  return { codec, calls, decoded };
}

const source = new Blob(["Exif GPS 52.5N 13.4E"], { type: "image/jpeg" });

describe("Foto neu erzeugen", () => {
  it("verkleinert auf höchstens 4096 px, Seitenverhältnis bleibt", () => {
    expect(fitWithin(6000, 3000)).toEqual({ width: 4096, height: 2048 });
    expect(fitWithin(3000, 6000)).toEqual({ width: 2048, height: 4096 });
    expect(fitWithin(1000, 800)).toEqual({ width: 1000, height: 800 });
    expect(MAX_PHOTO_SIDE).toBe(4096);
  });

  it("erzeugt ein neues Bild in Zielgröße und gibt das Quellbild frei", async () => {
    const { codec, calls, decoded } = fakeCodec({ width: 8000, height: 6000 });
    const out = await normalizePhoto(source, codec);
    expect(calls).toEqual([{ width: 4096, height: 3072, quality: 0.85 }]);
    // Das Ergebnis ist nicht die Quelldatei (die Metadaten trug), sondern ein neu erzeugtes JPEG.
    expect(out).not.toBe(source);
    expect(await out.text()).not.toContain("GPS");
    expect(await out.text()).not.toContain("Exif");
    expect(out.type).toBe("image/jpeg");
    expect(decoded.closed).toBe(true);
  });

  it("senkt Qualität und Größe, wenn das JPEG über 10 MB liegt", async () => {
    const { codec, calls } = fakeCodec({
      width: 4000,
      height: 3000,
      size: (width, quality) => (width > 3000 || quality > 0.6 ? MAX_PHOTO_BYTES + 1 : 1000),
    });
    const out = await normalizePhoto(source, codec);
    expect(out.size).toBe(1000);
    expect(calls.at(-1)).toMatchObject({ width: 3000, quality: 0.55 });
  });

  it("zu großes Foto ohne Ausweg: Fehler `too-large`", async () => {
    const { codec, decoded } = fakeCodec({ width: 4000, height: 3000, size: () => MAX_PHOTO_BYTES + 1 });
    await expect(normalizePhoto(source, codec)).rejects.toMatchObject({ reason: "too-large" });
    expect(decoded.closed).toBe(true);
  });

  it("nicht lesbares Format (z. B. HEIC ohne Unterstützung): Fehler `unsupported`", async () => {
    const { codec } = fakeCodec({ width: 1, height: 1, decodeFails: true });
    await expect(normalizePhoto(source, codec)).rejects.toBeInstanceOf(PhotoError);
    await expect(normalizePhoto(source, codec)).rejects.toMatchObject({ reason: "unsupported" });
  });

  it("Bild ohne Größe wird abgelehnt", async () => {
    const { codec } = fakeCodec({ width: 0, height: 0 });
    await expect(normalizePhoto(source, codec)).rejects.toMatchObject({ reason: "unsupported" });
  });

  it("Encoder liefert nichts: Fehler `failed`", async () => {
    const { codec } = fakeCodec({ width: 10, height: 10 });
    vi.spyOn(codec, "encode").mockResolvedValue(null);
    await expect(normalizePhoto(source, codec)).rejects.toMatchObject({ reason: "failed" });
  });
});

describe("JPEG-Metadaten entfernen", () => {
  it("entfernt EXIF, IPTC und Kommentare, behält JFIF, Farbprofil, Adobe und Bilddaten", () => {
    const keep = [
      ...segment(0xe0, "JFIF\0"),
      ...segment(0xe2, "ICC_PROFILE\0"),
      ...segment(0xee, "Adobe"),
      ...segment(0xdb, new Uint8Array([0, 1, 2])),
    ];
    const scan = [0xff, 0xda, 0, 2, 0x12, 0xff, 0x00, 0x34, 0xff, 0xd9];
    const input = new Uint8Array([
      0xff,
      0xd8,
      ...segment(0xe0, "JFIF\0"),
      ...segment(0xe1, "Exif\0\0Testgeraet"),
      ...segment(0xe2, "ICC_PROFILE\0"),
      ...segment(0xed, "Photoshop 3.0 IPTC"),
      ...segment(0xfe, "Kommentar"),
      ...segment(0xee, "Adobe"),
      ...segment(0xdb, new Uint8Array([0, 1, 2])),
      ...scan,
    ]);
    expect(Array.from(stripJpegMetadata(input))).toEqual([0xff, 0xd8, ...keep, ...scan]);
  });

  it("echtes JPEG mit EXIF und GPS: danach ohne Metadaten, Bild unverändert lesbar", async () => {
    const original = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#4a7" } })
      .withMetadata({
        exif: {
          IFD0: { Make: "Testgeraet" },
          IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 12/1" },
        },
      })
      .jpeg()
      .toBuffer();
    expect(original.includes("Exif")).toBe(true);
    const stripped = Buffer.from(stripJpegMetadata(new Uint8Array(original)));
    expect(stripped.includes("Exif")).toBe(false);
    expect(stripped.includes("Testgeraet")).toBe(false);
    const meta = await sharp(stripped).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 40, height: 20 });
    expect(meta.exif).toBeUndefined();
  });

  it("kein JPEG oder abgeschnitten: Fehler `failed`", () => {
    expect(() => stripJpegMetadata(new TextEncoder().encode("kein Bild"))).toThrow(PhotoError);
    expect(() => stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40, 1, 2]))).toThrow(
      PhotoError,
    );
  });
});
