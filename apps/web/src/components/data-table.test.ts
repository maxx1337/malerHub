import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest Datentabellen (docs/qualitaet.md): Tabellen nur über `DataTable`, damit Zebra,
 * Hervorhebung und sortierbare Köpfe überall gleich sind. Spalten ohne Sortierung nennen einen Grund
 * (`Th unsortable="…"`, vom Typ erzwungen); hier zusätzlich: der Grund ist nicht leer.
 */
const srcDir = fileURLToPath(new URL("..", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("Datentabellen", () => {
  it("kein eigenes <table>/<th> außerhalb von components/data-table.tsx", () => {
    const raw = sources(srcDir)
      .filter((f) => !f.endsWith(join("components", "data-table.tsx")))
      .filter((f) => /<(table|th)[\s>]/.test(readFileSync(f, "utf8")));
    expect(raw.map((f) => relative(srcDir, f))).toEqual([]);
  });

  it("jede nicht sortierbare Spalte nennt einen Grund", () => {
    const missing: string[] = [];
    for (const file of sources(srcDir)) {
      for (const tag of readFileSync(file, "utf8").match(/<Th\b[^>]*>/gs) ?? []) {
        if (!/unsortable="[^"]{3,}"/.test(tag)) missing.push(`${relative(srcDir, file)}: ${tag}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
