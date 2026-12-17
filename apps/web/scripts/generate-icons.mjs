// App-Icons aus den Master-Dateien erzeugen (`pnpm --filter @malerhub/web assets:icons`).
// Master in assets/brand/ (Prompts und Größen: docs/design.md). Fehlt ein Master, dient
// src/app/icon.svg als Vorlage. Ergebnis wird committet; im Build läuft nichts davon.
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateFavicon,
  generateMaskableAsset,
  generateTransparentAsset,
} from "@vite-pwa/assets-generator/api";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const brand = (name) => join(root, "assets/brand", name);
const out = (name) => join(root, "public/icons", name);
const ACCENT = "#0b5c7a";

const svg = await readFile(join(root, "src/app/icon.svg"), "utf8");
const master = existsSync(brand("icon-master.png"))
  ? await readFile(brand("icon-master.png"))
  : Buffer.from(svg);
const maskable = existsSync(brand("icon-maskable-master.png"))
  ? { image: await readFile(brand("icon-maskable-master.png")), padding: 0 }
  : { image: Buffer.from(svg), padding: 0.2 };
// Badge (Android-Statusleiste): nur die Form zählt (Alpha). Ohne Master: Motiv ohne Hintergrund.
const mono = existsSync(brand("icon-monochrome-master.png"))
  ? await readFile(brand("icon-monochrome-master.png"))
  : Buffer.from(svg.replace(/<rect width="512" height="512"[^>]*\/>/, "").replaceAll("#fff", "#000"));

const size = (n) => ({ width: n, height: n });
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

for (const n of [192, 512]) {
  await (await generateTransparentAsset("png", master, size(n), { padding: 0 })).toFile(out(`icon-${n}.png`));
  await (
    await generateMaskableAsset("png", maskable.image, size(n), {
      padding: maskable.padding,
      resizeOptions: { background: ACCENT, fit: "contain" },
    })
  ).toFile(out(`icon-maskable-${n}.png`));
}
await (
  await generateTransparentAsset("png", mono, size(96), {
    padding: 0.1,
    resizeOptions: { background: transparent, fit: "contain" },
  })
).toFile(out("badge-96.png"));
await (
  await generateMaskableAsset("png", master, size(180), { padding: 0, resizeOptions: { background: ACCENT } })
).toFile(join(root, "src/app/apple-icon.png"));
const ico = await generateFavicon(
  "png",
  await (await generateTransparentAsset("png", master, size(48), { padding: 0 })).toBuffer(),
);
await writeFile(join(root, "public/favicon.ico"), ico);
console.log("Icons erzeugt.");
