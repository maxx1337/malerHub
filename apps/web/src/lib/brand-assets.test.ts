import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

/** Markenbilder (docs/design.md, Abschnitt „Bilder“): Master und daraus erzeugte WebP-Dateien. */
const web = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

const MASTERS = [
  { file: "icon-master.png", width: 1024, height: 1024, alpha: false },
  { file: "icon-maskable-master.png", width: 1024, height: 1024, alpha: false },
  { file: "icon-monochrome-master.png", width: 1024, height: 1024, alpha: true },
  { file: "empty-first-use.png", width: 1600, height: 1200, alpha: true },
  { file: "onboarding-install.png", width: 1200, height: 1500, alpha: true },
] as const;

const WEBP = [
  { file: "empty-first-use-800.webp", width: 800, height: 600 },
  { file: "empty-first-use-1600.webp", width: 1600, height: 1200 },
  { file: "onboarding-install-600.webp", width: 600, height: 750 },
  { file: "onboarding-install-1200.webp", width: 1200, height: 1500 },
] as const;

describe("Master in assets/brand", () => {
  for (const m of MASTERS) {
    it(`${m.file}: ${m.width} x ${m.height}, Transparenz ${m.alpha ? "ja" : "nein"}`, async () => {
      const path = web(`assets/brand/${m.file}`);
      expect(existsSync(path)).toBe(true);
      const meta = await sharp(path).metadata();
      expect(meta.format).toBe("png");
      expect([meta.width, meta.height]).toEqual([m.width, m.height]);
      expect(meta.hasAlpha).toBe(m.alpha);
    });
  }

  it("Transparente Master haben tatsächlich durchsichtige Pixel (Ecke)", async () => {
    for (const file of ["icon-monochrome-master.png", "empty-first-use.png"]) {
      const { data } = await sharp(web(`assets/brand/${file}`))
        .extract({ left: 0, top: 0, width: 1, height: 1 })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(data[3], file).toBe(0);
    }
  });

  it("Monochrom ist reines Schwarz mit Alpha", async () => {
    const { data } = await sharp(web("assets/brand/icon-monochrome-master.png"))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      if ((data[i + 3] ?? 0) > 0) {
        expect([data[i], data[i + 1], data[i + 2]]).toEqual([0, 0, 0]);
        return;
      }
    }
    expect.unreachable("keine sichtbaren Pixel");
  });
});

describe("WebP in public/illustrations", () => {
  for (const w of WEBP) {
    it(`${w.file}: ${w.width} x ${w.height}`, async () => {
      const path = web(`public/illustrations/${w.file}`);
      expect(existsSync(path)).toBe(true);
      const meta = await sharp(path).metadata();
      expect(meta.format).toBe("webp");
      expect([meta.width, meta.height]).toEqual([w.width, w.height]);
      expect(meta.hasAlpha).toBe(true);
    });
  }
});
