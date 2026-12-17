import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Navigation: Jede angemeldete Seite (mit Seitenrahmen) hat einen Weg zurück über
 * `back` am `Page`. Ausnahmen: die Startseite selbst und Seiten ohne Rahmen (Anmeldung,
 * Einladung, Offline-Erfassung, Betreiber), die ihre Wege selbst anbieten.
 */
const appDir = fileURLToPath(new URL(".", import.meta.url));

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return pages(path);
    return e.name === "page.tsx" ? [path] : [];
  });
}

const START = join("(start)", "page.tsx");

describe("Navigation", () => {
  it("jede Seite mit Seitenrahmen hat einen Zurück-Weg (`back`)", () => {
    const missing: string[] = [];
    for (const file of pages(appDir)) {
      const rel = relative(appDir, file);
      if (rel === START) continue;
      const source = readFileSync(file, "utf8");
      // Alle <Page …>-Aufrufe, auch über mehrere Zeilen.
      for (const tag of source.match(/<Page\b[^>]*>/gs) ?? []) {
        if (/shell=\{false\}/.test(tag)) continue;
        if (!/\bback=/.test(tag)) missing.push(rel);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keine selbstgebauten kleinen Zurück-Links mehr", () => {
    const old = pages(appDir).filter((f) => readFileSync(f, "utf8").includes("← Zurück"));
    expect(old.map((f) => relative(appDir, f))).toEqual([]);
  });
});
