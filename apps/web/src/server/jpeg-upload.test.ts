import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { rebuildJpeg } from "./jpeg-upload";

const image = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#4a7" } });

const segment = (marker: number, text: string) => {
  const body = Buffer.from(text);
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};

describe("rebuildJpeg", () => {
  it("dreht und entfernt EXIF, GPS, XMP und IPTC in Bild und Vorschau", async () => {
    const withExif = await image(1200, 600)
      .withMetadata({
        orientation: 6,
        exif: { IFD0: { Make: "Testgeraet" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 12/1" } },
      })
      .jpeg()
      .toBuffer();
    const upload = Buffer.concat([
      withExif.subarray(0, 2),
      segment(0xe1, "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>XMPGEHEIM</x:xmpmeta>"),
      segment(0xed, "Photoshop 3.0\0IPTCGEHEIM"),
      withExif.subarray(2),
    ]);
    const result = await rebuildJpeg(upload);
    if (typeof result === "number") throw new Error(`abgelehnt: ${result}`);
    for (const [bytes, width, height] of [
      [result.photo, 600, 1200],
      [result.thumb, 240, 480],
    ] as const) {
      const meta = await sharp(bytes).metadata();
      expect(meta).toMatchObject({ format: "jpeg", width, height });
      expect([meta.exif, meta.xmp, meta.iptc, meta.orientation]).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
      const raw = Buffer.from(bytes);
      for (const text of ["Testgeraet", "XMPGEHEIM", "IPTCGEHEIM", "Exif"])
        expect(raw.includes(text)).toBe(false);
    }
  });

  it("lehnt beschädigte, umbenannte und zu große Bilder ab", async () => {
    const noise = Buffer.alloc(300 * 300 * 3, 0).map((_, i) => (i * 7919) % 251);
    const jpeg = await sharp(noise, { raw: { width: 300, height: 300, channels: 3 } })
      .jpeg()
      .toBuffer();
    // Gültiger Anfang, Bilddaten fehlen.
    expect(await rebuildJpeg(jpeg.subarray(0, jpeg.length / 2))).toBe(415);
    expect(await rebuildJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))).toBe(415);
    expect(await rebuildJpeg(await image(10, 10).png().toBuffer())).toBe(415);
    expect(await rebuildJpeg(await image(4097, 10).jpeg().toBuffer())).toBe(413);
    expect(typeof (await rebuildJpeg(await image(4096, 10).jpeg().toBuffer()))).toBe("object");
  });
});
