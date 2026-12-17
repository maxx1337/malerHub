// Illustrationen für die App als WebP erzeugen (`pnpm --filter @malerhub/web assets:illustrations`).
// Master (PNG, transparent) liegen in assets/brand/, Ziel ist public/illustrations/. Ergebnis wird
// committet; im Build läuft nichts davon. Größen und Einsatz: docs/design.md, Abschnitt „Bilder“.
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public/illustrations");

/** Breiten je Master. Höhe ergibt sich aus dem Seitenverhältnis, nie verzerrt. */
const JOBS = [
  { master: "empty-first-use.png", widths: [800, 1600] },
  { master: "onboarding-install.png", widths: [600, 1200] },
];

await mkdir(out, { recursive: true });
for (const { master, widths } of JOBS) {
  const name = master.replace(/\.png$/, "");
  for (const width of widths) {
    const file = join(out, `${name}-${width}.webp`);
    const info = await sharp(join(root, "assets/brand", master))
      .resize({ width })
      .webp({ quality: 86, alphaQuality: 100, effort: 6 })
      .toFile(file);
    console.log(`${name}-${width}.webp ${info.width}x${info.height} ${Math.round(info.size / 1024)} KB`);
  }
}
