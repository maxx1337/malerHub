import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Use-Case-Schicht (B4): Seiten, Layouts, Server Actions und Route Handler unter `app/`
 * sind nur Adapter. Datenbankzugriff (`withTenant`) und Protokoll (`writeAudit`) gehören in
 * Service-Funktionen `(db, ctx, input)` unter `server/` oder `modules/<modul>/`, die selbst
 * `authorize` aufrufen. Sonst würde ein weiterer Zugang (z. B. MCP, ADR 0023) die Prüfungen umgehen.
 * Grenze: Der Test liest den Quelltext per Muster, nicht per Syntaxbaum.
 */
const appDir = fileURLToPath(new URL(".", import.meta.url));

const FORBIDDEN: { pattern: RegExp; name: string }[] = [
  { pattern: /\.withTenant\s*\(/, name: "withTenant" },
  { pattern: /\bwriteAudit\b/, name: "writeAudit" },
];

/** Verbotene Aufrufe in einem Quelltext (Kommentare zählen mit: lieber umformulieren). */
export function forbiddenCalls(source: string): string[] {
  return FORBIDDEN.filter(({ pattern }) => pattern.test(source)).map(({ name }) => name);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("Use-Case-Schicht", () => {
  it("app/ enthält kein withTenant und kein writeAudit", () => {
    const files = sourceFiles(appDir);
    expect(files.length).toBeGreaterThan(20);
    const violations = files.flatMap((file) =>
      forbiddenCalls(readFileSync(file, "utf8")).map((name) => `${relative(appDir, file)}: ${name}`),
    );
    expect(violations).toEqual([]);
  });

  it("Seiten ohne Recht zeigen `NoAccess` statt eines eigenen Hinweises (B5)", () => {
    const own = sourceFiles(appDir)
      .filter((file) => file.endsWith("page.tsx"))
      .filter((file) => readFileSync(file, "utf8").includes("keine Berechtigung"))
      .map((file) => relative(appDir, file));
    expect(own).toEqual([]);
  });

  it("die Prüfung erkennt Verstöße", () => {
    expect(forbiddenCalls("const rows = await db().withTenant(ctx, (tx) => tx.select());")).toEqual([
      "withTenant",
    ]);
    expect(forbiddenCalls("await db()\n  .withTenant (ctx, fn);")).toEqual(["withTenant"]);
    expect(forbiddenCalls('import { writeAudit } from "@malerhub/db";')).toEqual(["writeAudit"]);
    expect(forbiddenCalls("const team = await listTeam(db(), ctx);")).toEqual([]);
  });
});
