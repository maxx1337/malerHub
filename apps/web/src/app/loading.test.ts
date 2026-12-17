import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Ladezustand (docs/qualitaet.md, Muster „Laden“): Jede Seite mit App-Rahmen hat ein
 * `loading.tsx` mit `PageSkeleton`, damit Seitenwechsel sofort ein Skelett zeigen.
 *
 * Seiten ohne Rahmen (`shell={false}`) unter einem Ordner mit Skelett brauchen ein eigenes Skelett
 * ohne Rahmen: sonst stünde das Skelett der Elternseite (mit Navigation und Namen) im HTML, etwa in
 * der vom Service Worker gespeicherten Offline-Erfassung (ADR 0026).
 */
const appDir = fileURLToPath(new URL(".", import.meta.url));

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return pages(path);
    return e.name === "page.tsx" ? [path] : [];
  });
}

const pageTags = (source: string) => source.match(/<Page\b[^>]*>/gs) ?? [];
const withShell = (source: string) => pageTags(source).some((tag) => !/shell=\{false\}/.test(tag));

function ancestorHasLoading(dir: string): boolean {
  let current = dirname(dir);
  while (current.startsWith(appDir.replace(/\/$/, "")) && current !== dirname(appDir)) {
    if (existsSync(join(current, "loading.tsx"))) return true;
    current = dirname(current);
  }
  return false;
}

describe("Ladezustand", () => {
  it("jede Seite mit App-Rahmen hat ein loading.tsx mit PageSkeleton", () => {
    const missing = pages(appDir)
      .filter((file) => withShell(readFileSync(file, "utf8")))
      .map(dirname)
      .filter((dir) => {
        const loading = join(dir, "loading.tsx");
        return !existsSync(loading) || !readFileSync(loading, "utf8").includes("<PageSkeleton");
      });
    expect(missing.map((d) => relative(appDir, d) || ".")).toEqual([]);
  });

  it("Seiten ohne Rahmen unter einem Skelett haben ein eigenes Skelett ohne Rahmen", () => {
    const wrong = pages(appDir)
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        return pageTags(source).length > 0 && !withShell(source);
      })
      .map(dirname)
      .filter((dir) => ancestorHasLoading(dir))
      .filter((dir) => {
        const loading = join(dir, "loading.tsx");
        return !existsSync(loading) || !readFileSync(loading, "utf8").includes("shell={false}");
      });
    expect(wrong.map((d) => relative(appDir, d))).toEqual([]);
  });

  it("kein loading.tsx direkt in app/ (es läge auch um Anmeldung und Offline-Erfassung)", () => {
    expect(existsSync(join(appDir, "loading.tsx"))).toBe(false);
  });
});
