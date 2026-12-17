import { describe, expect, it, vi } from "vitest";
import {
  type DecodedPhoto,
  fitWithin,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_SIDE,
  normalizePhoto,
  type PhotoCodec,
  PhotoError,
} from "./photo-normalize";

interface FakeDecoded extends DecodedPhoto {
  closed: boolean;
}

/** Codec ohne Browser: `exif` steht für Metadaten der Quelle, das Ergebnis enthält nie welche. */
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
      return new Blob([new Uint8Array(opts.size?.(width, quality) ?? 100)], { type: "image/jpeg" });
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
