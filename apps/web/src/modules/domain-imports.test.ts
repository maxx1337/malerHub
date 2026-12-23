import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest `domain.ts` (B8): Die Datei `domain.ts` jedes Moduls wird von Client- und Servercode importiert.
 * Gerät dort Servercode hinein (Datenbank, Speicher, `server-only`), landet er im Browser-Bundle.
 * Erlaubt sind nur reine Typ-Importe (werden beim Bauen entfernt), `zod` und browsertaugliche Teile von `@malerhub/shared`. Grenzen: Der Test prüft nur die Datei selbst (keine Importe über andere Dateien) und liest Importe per Muster, nicht per Syntaxbaum.
 */
const modulesDir = fileURLToPath(new URL(".", import.meta.url));

/** Import-Anweisungen (auch mehrzeilig) und dynamische Imports eines Quelltexts. */
const STATIC_IMPORT =
  /^\s*(?:import|export)\s+(type\s+)?[^;"']*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*["']([^"']+)["']/g;
/**
 * `@malerhub/shared` nur mit Unterpfaden, die im Browser laufen (kein Node, keine Umgebung):
 * `env` und `import-key` (Node-Krypto) sind es nicht, `demo-data` ist nur für Dev und Seeds.
 */
const ALLOWED = /^(?:zod|@malerhub\/shared\/(?:berlin|tenant-slug|custom-domain|winworker-import))$/;

/** Wertimporte, die nicht erlaubt sind (Typ-Importe sind es immer). */
export function forbiddenImports(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(STATIC_IMPORT)) {
    const isType = m[1] !== undefined;
    const specifier = m[2] ?? m[3] ?? "";
    if (!isType && !ALLOWED.test(specifier)) found.push(specifier);
  }
  for (const m of source.matchAll(DYNAMIC_IMPORT)) found.push(m[1] ?? "");
  return found;
}

function domainFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return domainFiles(path);
    return e.name === "domain.ts" ? [path] : [];
  });
}

describe("domain.ts", () => {
  it("importiert nur zod, browsertaugliches @malerhub/shared und Typen", () => {
    const files = domainFiles(modulesDir);
    expect(files.length).toBeGreaterThanOrEqual(3);
    const violations = files.flatMap((file) =>
      forbiddenImports(readFileSync(file, "utf8")).map((s) => `${relative(modulesDir, file)}: ${s}`),
    );
    expect(violations).toEqual([]);
  });

  it("die Prüfung erkennt Verstöße", () => {
    expect(forbiddenImports('import * as z from "zod";\nimport type { X } from "@malerhub/db";')).toEqual([]);
    expect(forbiddenImports('import { PgDatabase } from "@malerhub/db";')).toEqual(["@malerhub/db"]);
    expect(forbiddenImports('import "server-only";')).toEqual(["server-only"]);
    expect(forbiddenImports('import {\n  a,\n  b,\n} from "@/server/db";')).toEqual(["@/server/db"]);
    expect(forbiddenImports('export { x } from "./service";')).toEqual(["./service"]);
    expect(forbiddenImports('const m = await import("node:fs");')).toEqual(["node:fs"]);
    expect(forbiddenImports('import { a } from "@malerhub/shared/tenant-slug";')).toEqual([]);
    expect(forbiddenImports('import { a } from "@malerhub/shared/env";')).toEqual(["@malerhub/shared/env"]);
    expect(forbiddenImports('import { a } from "@malerhub/shared/import-key";')).toEqual([
      "@malerhub/shared/import-key",
    ]);
  });
});
