import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { makeThumbnail, THUMB_SIDE } from "./thumbnail";

/** Testbild mit Gerätename, GPS-Daten und Drehung in den Metadaten (erfunden). */
const withGps = (width: number, height: number, orientation = 1) =>
  sharp({ create: { width, height, channels: 3, background: "#468" } })
    .withMetadata({
      orientation,
      exif: {
        IFD0: { Make: "Testgeraet" },
        IFD3: {
          GPSLatitudeRef: "N",
          GPSLatitude: "52/1 31/1 12/1",
          GPSLongitudeRef: "E",
          GPSLongitude: "13/1 24/1 18/1",
        },
      },
    })
    .jpeg()
    .toBuffer();

describe("Vorschaubild", () => {
  it("verkleinert auf 480 px und enthält weder EXIF noch GPS", async () => {
    const input = await withGps(4000, 3000);
    expect(input.includes("Testgeraet")).toBe(true);
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await makeThumbnail(input);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([THUMB_SIDE, 360]);
    expect(meta.exif).toBeUndefined();
    const text = Buffer.from(out).toString("latin1");
    expect(text).not.toContain("Exif");
    expect(text).not.toContain("Testgeraet");
  });

  it("wendet die Drehung aus EXIF an", async () => {
    const out = await makeThumbnail(await withGps(1000, 500, 6));
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([240, 480]);
  });

  it("vergrößert kleine Bilder nicht", async () => {
    const out = await makeThumbnail(await withGps(200, 100));
    expect((await sharp(out).metadata()).width).toBe(200);
  });

  it("kein Bild: Fehler", async () => {
    await expect(makeThumbnail(new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});
