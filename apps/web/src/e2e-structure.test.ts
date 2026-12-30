import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest E2E: Jeder Test bekommt über `e2e/fixtures.ts` eine eigene Client-IP, damit die
 * Rate Limits der Anmeldeschicht (z. B. 10 Einladungen je 5 Minuten und IP) nicht über alle seriell
 * laufenden Specs hinweg reißen. Darum: nur aus `./fixtures` importieren, weitere Kontexte nur über
 * `newContext`, keine festen `x-forwarded-for`-Werte in Specs.
 */
const e2eDir = fileURLToPath(new URL("../e2e", import.meta.url));

/** Dürfen Playwright direkt nutzen: die Fixtures selbst und `phones.ts` (Geräteliste für die Konfiguration). */
const ALLOWED_PLAYWRIGHT = new Set(["fixtures.ts", "phones.ts"]);

const files = readdirSync(e2eDir).filter((f) => f.endsWith(".ts"));

function offenders(test: (name: string, source: string) => boolean): string[] {
  return files
    .filter((f) => test(f, readFileSync(join(e2eDir, f), "utf8")))
    .map((f) => relative(e2eDir, join(e2eDir, f)));
}

describe("E2E-Struktur (Test-IP je Test)", () => {
  it("findet die E2E-Dateien", () => {
    expect(files).toContain("fixtures.ts");
  });

  it("Playwright nur über ./fixtures importieren", () => {
    expect(
      offenders((name, src) => !ALLOWED_PLAYWRIGHT.has(name) && /from\s+["']@playwright\/test["']/.test(src)),
    ).toEqual([]);
  });

  it("keine eigenen Kontexte mit browser.newContext (stattdessen Fixture newContext)", () => {
    expect(offenders((name, src) => name !== "fixtures.ts" && /\.newContext\(/.test(src))).toEqual([]);
  });

  it("keine festen x-forwarded-for-Werte außerhalb der Fixtures", () => {
    expect(offenders((name, src) => name !== "fixtures.ts" && /x-forwarded-for/i.test(src))).toEqual([]);
  });

  // Simulierte Kamera unter Windows: Auflösung über Full HD lässt das Testgerät verschwinden.
  it("Fixtures begrenzen die Kamera-Auflösung für den Standard-Kontext und jeden weiteren Kontext", () => {
    const fixtures = readFileSync(join(e2eDir, "fixtures.ts"), "utf8");
    expect(fixtures.match(/addInitScript\(FAKE_CAMERA_LIMIT\)/g)?.length).toBe(2);
    expect(fixtures.match(/addInitScript\(NO_PUSH_QUESTION\)/g)?.length).toBe(2);
    expect(fixtures).toMatch(/auto:\s*true/);
  });
});
