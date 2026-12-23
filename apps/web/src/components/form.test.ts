import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replaceAll(path.sep, "/"))
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => ({ file: f, source: readFileSync(path.join(SRC, f), "utf8") }));

const matching = (pattern: RegExp) =>
  sources.filter((s) => s.file !== "components/form.tsx" && pattern.test(s.source)).map((s) => s.file);

describe("Formularbausteine", () => {
  it("keine eigenen Feld-Klassen neben components/form.tsx", () => {
    expect(matching(/const (field|control)\s*=\s*["'`]/)).toEqual([]);
  });

  it("laufende Aktionen nutzen `busy` statt `disabled` (Fokus bleibt auf dem Knopf)", () => {
    expect(matching(/<Button\b[^>]*?\sdisabled=\{\s*(pending|busy|sending)\b/s)).toEqual([]);
  });
});
