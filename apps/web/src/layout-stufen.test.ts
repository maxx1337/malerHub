import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Layout-Stufen (docs/design.md): Es gibt genau drei Stufen, Handy (< 768 px),
 * Tablet (`md:`, ab 768 px) und Desktop (`xl:`, ab 1280 px). Die Zwischenstufe `lg:` (1024 px)
 * würde Tabellen an einer vierten Schwelle umschalten. Komponenten, die auf den
 * Platz im Seitenrahmen reagieren, nutzen Container-Queries (`@min-[800px]:`).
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

  it("Container-Schwelle: Tablet quer (1024 px) hat sicher Platz, Tablet hoch (820 px) nicht", () => {
    // Platz im Seitenrahmen = Fensterbreite - Rand (2 x 32, `md:px-8` in page.tsx) - Scrollbalken (bis 20).
    // Unter `xl` liegt die Navigation oben und kostet keine Breite. Ändern sich diese Maße, hier nachziehen.
    const quer = 1024 - 64 - 20;
    const hoch = 820 - 64;
    const thresholds = sources(srcDir).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/@min-\[(\d+)px\]/g)].map((m) => Number(m[1])),
    );
    expect(thresholds.length).toBeGreaterThan(0);
    for (const t of thresholds) {
      expect(t, "Schwelle muss mit Scrollbalken auf Tablet quer erreicht werden").toBeLessThanOrEqual(
        quer - 20,
      );
      expect(t, "Schwelle darf auf Tablet hoch nicht erreicht werden").toBeGreaterThan(hoch);
    }
  });

  it('Team (`wide="full"`): 768 px Fenster erreicht `@tablet`, 1280 px `@desktop`, 639 px keins', () => {
    const css = readFileSync(join(srcDir, "app/globals.css"), "utf8");
    const step = (name: string) => Number(css.match(new RegExp(`--container-${name}: (\\d+)px`))?.[1]);
    // Rand 2 x 16 (Handy), 2 x 24 (`md:px-6`, `xl:` mindestens 1.5rem), Sidebar 232 (`xl:w-58`), Scrollbalken 20.
    expect(step("tablet")).toBeGreaterThan(639 - 32);
    expect(step("tablet")).toBeLessThanOrEqual(768 - 48 - 20);
    expect(step("desktop")).toBeGreaterThan(820 - 48);
    expect(step("desktop")).toBeLessThanOrEqual(1280 - 232 - 48 - 20);
  });
});
