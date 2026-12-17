import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Strukturtest UI-Bibliotheken (ADR 0030): Bedienmuster nur mit Base UI. Keine zweite Bibliothek
 * für Dialoge, Menüs und Auswahllisten (Radix, React Aria, Headless UI, Ariakit), sonst gibt es
 * zwei Verhaltensweisen, zwei CSP-Lösungen und doppelten Code im Bundle. Base UI nur über
 * Unterpfade (`@base-ui/react/drawer`), damit nur genutzte Bausteine geladen werden.
 */
const srcDir = fileURLToPath(new URL(".", import.meta.url));
const repoDir = fileURLToPath(new URL("../../../", import.meta.url));

/** Paketnamen, die nicht neben Base UI stehen dürfen. */
const FORBIDDEN_PACKAGE =
  /^(?:@radix-ui\/.+|radix-ui|react-aria|react-aria-components|@react-aria\/.+|react-stately|@react-stately\/.+|@headlessui\/react|@ariakit\/.+|ariakit)$/;

const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["']([^"']+)["']/g;

function importedPackages(code: string): string[] {
  return [...code.matchAll(IMPORT)].map((m) => m[1] ?? "");
}

/** Paketname eines Imports: `@scope/name/unterpfad` → `@scope/name`, `name/unterpfad` → `name`. */
function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts") ? [path] : [];
  });
}

function manifests(): string[] {
  const dirs = ["apps", "packages"].flatMap((group) =>
    readdirSync(join(repoDir, group), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => join(repoDir, group, e.name)),
  );
  return [repoDir, ...dirs].map((dir) => join(dir, "package.json"));
}

function readManifest(path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

describe("UI-Bibliotheken", () => {
  it("erkennt verbotene Pakete und Importe", () => {
    expect(importedPackages(`import { Dialog } from "@radix-ui/react-dialog";`)).toEqual([
      "@radix-ui/react-dialog",
    ]);
    expect(FORBIDDEN_PACKAGE.test("@radix-ui/react-dialog")).toBe(true);
    expect(FORBIDDEN_PACKAGE.test("radix-ui")).toBe(true);
    expect(FORBIDDEN_PACKAGE.test("react-aria-components")).toBe(true);
    expect(FORBIDDEN_PACKAGE.test("@react-aria/dialog")).toBe(true);
    expect(FORBIDDEN_PACKAGE.test(packageName("react-aria-components/Button"))).toBe(true);
    expect(FORBIDDEN_PACKAGE.test(packageName("@base-ui/react/dialog"))).toBe(false);
  });

  it("keine zweite Bibliothek für Bedienmuster in den Abhängigkeiten", () => {
    const found = manifests().flatMap((file) => {
      const manifest = readManifest(file);
      if (!manifest) return [];
      return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap(
        (key) => {
          const deps = manifest[key];
          if (typeof deps !== "object" || deps === null) return [];
          return Object.keys(deps)
            .filter((name) => FORBIDDEN_PACKAGE.test(name))
            .map((name) => `${relative(repoDir, file)}: ${name}`);
        },
      );
    });
    expect(found).toEqual([]);
  });

  it("keine Importe aus Radix, React Aria und Co. im App-Code", () => {
    const found = sources(srcDir).flatMap((file) =>
      importedPackages(readFileSync(file, "utf8"))
        .filter((name) => FORBIDDEN_PACKAGE.test(packageName(name)))
        .map((name) => `${relative(srcDir, file)}: ${name}`),
    );
    expect(found).toEqual([]);
  });

  it("Base UI nur über Unterpfade importieren", () => {
    const found = sources(srcDir).flatMap((file) =>
      importedPackages(readFileSync(file, "utf8"))
        .filter((name) => name === "@base-ui/react")
        .map((name) => `${relative(srcDir, file)}: ${name}`),
    );
    expect(found).toEqual([]);
  });
});
