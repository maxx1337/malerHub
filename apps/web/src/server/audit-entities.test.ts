import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AUDIT_ENTITIES } from "./audit-view";

/**
 * Strukturtest Protokoll: Jeder Bereich (`entityType`), der irgendwo ins Protokoll geschrieben wird,
 * braucht eine deutsche Bezeichnung in `AUDIT_ENTITIES`. Sonst zeigt `/verwaltung/protokoll` den
 * technischen Namen. Grenze: Der Test liest den Quelltext per Muster, nicht per Syntaxbaum; erkannt
 * werden `entityType: "…"` und die Hilfsfunktion `audit(tx, …, aktion, "bereich", …)` der
 * Betreiber-Oberfläche.
 */
const root = fileURLToPath(new URL("../../../../", import.meta.url));

const PATTERNS = [
  /\bentityType:\s*"([a-z_]+)"/g,
  /\baudit\(\s*tx\s*,[^,]+,[^,]+,\s*"[a-z]+"\s*,\s*"([a-z_]+)"/g,
];

/** Alle Bereiche, die ein Quelltext ins Protokoll schreibt. */
export function auditEntities(source: string): string[] {
  return PATTERNS.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[1] ?? ""));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

const sourceDirs = () => [
  join(root, "apps/web/src"),
  ...readdirSync(join(root, "packages"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .flatMap((e) => ["src", "scripts"].map((sub) => join(root, "packages", e.name, sub)))
    .filter((dir) => {
      try {
        return readdirSync(dir).length > 0;
      } catch {
        return false;
      }
    }),
];

describe("Protokoll-Bereiche", () => {
  it("erkennt beide Schreibweisen", () => {
    expect(
      auditEntities(`await writeAudit(tx, { action: "view", entityType: "customer" });
        await audit(tx, operatorId, tenantId, "update", "tenant_domain", tenantId);`),
    ).toEqual(["customer", "tenant_domain"]);
  });

  it("jeder verwendete Bereich hat eine deutsche Bezeichnung", () => {
    const found = sourceDirs().flatMap((dir) =>
      sourceFiles(dir).flatMap((file) =>
        auditEntities(readFileSync(file, "utf8")).map((entity) => ({ entity, file: relative(root, file) })),
      ),
    );
    expect(found.length).toBeGreaterThan(20);
    const missing = found.filter(({ entity }) => !Object.hasOwn(AUDIT_ENTITIES, entity));
    expect(missing.map(({ entity, file }) => `${file}: ${entity}`)).toEqual([]);
  });
});
