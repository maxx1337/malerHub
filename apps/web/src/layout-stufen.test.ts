import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Layout-Stufen (docs/design.md): Es gibt genau drei Stufen, Handy (< 768 px),
 * Tablet (`md:`, ab 768 px) und Desktop (`xl:`, ab 1280 px). Die Zwischenstufe `lg:` (1024 px)
 * würde Tabellen an einer vierten Schwelle umschalten. Komponenten, die auf den
 * Platz im Seitenrahmen reagieren, nutzen Container-Queries (`@min-[840px]:`).
 */
const srcDir = fileURLToPath(new URL(".", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("Layout-Stufen", () => {
  it("kein `lg:` (Desktop beginnt bei `xl:`, 1280 px)", () => {
    const hits = sources(srcDir)
      .filter((f) => /(?<![\w-])(?:max-)?lg:/.test(readFileSync(f, "utf8")))
      .map((f) => relative(srcDir, f));
    expect(hits).toEqual([]);
  });
});
