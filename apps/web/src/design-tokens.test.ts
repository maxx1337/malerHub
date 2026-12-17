import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Design-System (docs/design.md): Farben nur über Tokens (`bg-surface`, `text-muted`,
 * `bg-accent`, …), keine Tailwind-Palettenklassen. Sonst entstehen wieder mehrere Akzent- und
 * Grautöne, und Dark Mode bricht. Ausnahme: Kamera-Vorschau (`bg-black`).
 */
const srcDir = fileURLToPath(new URL(".", import.meta.url));
const PALETTE =
  /(?<![\w-])(?:[a-z-]+:)*(?:bg|text|border|outline|ring|divide|fill|stroke|from|via|to|decoration|accent|placeholder|caret|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("Design-Tokens", () => {
  it("keine Tailwind-Palettenfarben im App-Code", () => {
    const found = sources(srcDir).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(PALETTE)].map((m) => `${relative(srcDir, file)}: ${m[0]}`),
    );
    expect(found).toEqual([]);
  });
});
