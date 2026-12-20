import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Die Anonymisierung (sql/tools/rules.mjs, Abschnitt „Geheimnisse“) und die Sperre für den Lese-Login
 * (sql/readonly-geheimnisse-sperren.sql) müssen dieselben Geheimnis-Spalten kennen. Sonst bleibt eine
 * Spalte für malerHub-sync lesbar, die die Anonymisierung längst als Geheimnis behandelt.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function secretsInRules(): string[] {
  const text = read("../sql/tools/rules.mjs");
  const block = /\/\/ Geheimnisse\r?\n([\s\S]*?)\r?\n\s*\/\//.exec(text)?.[1] ?? "";
  return [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
}

function deniedColumns(): string[] {
  const text = read("../sql/readonly-geheimnisse-sperren.sql");
  const block = /INSERT @ziele VALUES([\s\S]*?);/.exec(text)?.[1] ?? "";
  return [...block.matchAll(/\(N'[^']+',\s*N'[^']+',\s*N'([^']+)'\)/g)].map((m) => m[1] ?? "");
}

describe("Geheimnis-Spalten", () => {
  it("jede Geheimnis-Spalte der Anonymisierung ist für den Lese-Login gesperrt", () => {
    const secrets = secretsInRules();
    expect(secrets.length).toBeGreaterThan(5);
    expect(new Set(deniedColumns())).toEqual(new Set(secrets));
  });
});
