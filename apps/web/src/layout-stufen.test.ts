import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Layout-Stufen (docs/design.md): Es gibt genau drei Stufen, Handy (< 768 px),
 * Tablet (`md:`, ab 768 px) und Desktop (`xl:`, ab 1024 px mit Seitenleiste, `--breakpoint-xl`).
 * `lg:` läge auf derselben Breite und wäre ein zweiter Name dafür. Komponenten, die auf den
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

const css = readFileSync(join(srcDir, "app/globals.css"), "utf8");
const shell = readFileSync(join(srcDir, "components/app-shell.tsx"), "utf8");
const page = readFileSync(join(srcDir, "components/page.tsx"), "utf8");

/** Breiten in px. Ändern sich diese Maße im Code, schlägt „Maße stimmen“ an: dann hier nachziehen. */
const DESKTOP = 1024;
const SCROLLBAR = 20;
const SIDEBAR = 232; // `xl:w-58`
const RAIL = 104; // `w-26`, eingeklappt
/** Seitenrand je Seite ab `xl`: 24 px bei 1024 px, 40 px ab 1280 px (page.tsx). */
const desktopPadding = (width: number) => Math.min(40, Math.max(24, width * 0.0625 - 40));
/** Platz im Seitenrahmen neben der Navigation, mit Scrollbalken. */
const desktopSpace = (width: number, nav: number) => width - nav - 2 * desktopPadding(width) - SCROLLBAR;

describe("Layout-Stufen", () => {
  it("kein `lg:` (Desktop beginnt bei `xl:`, 1024 px)", () => {
    const hits = sources(srcDir)
      .filter((f) => /(?<![\w-])(?:max-)?lg:/.test(readFileSync(f, "utf8")))
      .map((f) => relative(srcDir, f));
    expect(hits).toEqual([]);
  });

  it("Maße stimmen mit globals.css, app-shell.tsx und page.tsx überein", () => {
    expect(Number(css.match(/--breakpoint-xl: (\d+)rem/)?.[1]) * 16).toBe(DESKTOP);
    expect(shell).toContain('"w-26 px-2');
    expect(shell).toContain("xl:w-58");
    expect(page).toContain("md:px-8");
    expect(page).toContain("xl:px-[clamp(1.5rem,6.25vw-2.5rem,2.5rem)]");
    expect([desktopPadding(1024), desktopPadding(1280), desktopPadding(1440)]).toEqual([24, 40, 40]);
  });

  it("Container-Schwelle: zwei Spalten nur, wo neben der Navigation Platz ist", () => {
    // Tablet: die Navigation kostet keine Breite, nur der Rand (2 x 32, `md:px-8`).
    const tabletHoch = 820 - 64;
    const tabletBreit = 1023 - 64 - SCROLLBAR;
    // Bei 1024 px kostet die Seitenleiste 232 px: ausgeklappt eine Spalte, eingeklappt zwei.
    const desktopKlein = 1024 - SIDEBAR - 2 * 24;
    const thresholds = sources(srcDir).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/@min-\[(\d+)px\]/g)].map((m) => Number(m[1])),
    );
    expect(thresholds.length).toBeGreaterThan(0);
    for (const t of thresholds) {
      expect(t, "nicht auf Tablet hoch").toBeGreaterThan(tabletHoch);
      expect(t, "nicht bei 1024 px neben der ausgeklappten Seitenleiste").toBeGreaterThan(desktopKlein);
      expect(t, "auf breitem Tablet mit Scrollbalken").toBeLessThanOrEqual(tabletBreit - 20);
      expect(t, "bei 1024 px mit eingeklappter Seitenleiste").toBeLessThanOrEqual(
        desktopSpace(1024, RAIL) - 20,
      );
      expect(t, "bei 1280 px mit ausgeklappter Seitenleiste").toBeLessThanOrEqual(
        desktopSpace(1280, SIDEBAR) - 20,
      );
    }
  });

  it('Team (`wide="full"`): 768 und 1024 px Fenster erreichen `@tablet`, 1280 px `@desktop`, 639 px keins', () => {
    const step = (name: string) => Number(css.match(new RegExp(`--container-${name}: (\\d+)px`))?.[1]);
    // Rand 2 x 16 (Handy), 2 x 24 (`md:px-6`, `xl:` mindestens 1.5rem).
    expect(step("tablet")).toBeGreaterThan(639 - 32);
    expect(step("tablet")).toBeLessThanOrEqual(768 - 48 - SCROLLBAR);
    expect(step("tablet")).toBeLessThanOrEqual(1024 - SIDEBAR - 48 - SCROLLBAR);
    expect(step("desktop")).toBeGreaterThan(820 - 48);
    expect(step("desktop")).toBeGreaterThan(1024 - SIDEBAR - 48);
    expect(step("desktop")).toBeLessThanOrEqual(1280 - SIDEBAR - 48 - SCROLLBAR);
  });

  it("Baustellen (`@site-table`): 1024 px Liste (auch mit eingeklappter Leiste), 1280 px Tabelle", () => {
    const table = Number(css.match(/--container-site-table: (\d+)px/)?.[1]);
    expect(table).toBeGreaterThan(1024 - RAIL - 2 * desktopPadding(1024));
    expect(table).toBeLessThanOrEqual(desktopSpace(1280, SIDEBAR));
  });
});
