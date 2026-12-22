import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadLocalEnv } from "./local-env";

const repoRoot = join(import.meta.dirname, "..");
const dirs: string[] = [];

function tempRoot(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "malerhub-env-"));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("loadLocalEnv", () => {
  it("füllt fehlende Variablen aus der .env im Hauptordner", () => {
    const env: NodeJS.ProcessEnv = {};
    const result = loadLocalEnv(
      tempRoot({ ".env": "OPERATOR_URL=http://betreiber.localhost:3000\n# AUS=1\n" }),
      env,
    );
    expect(result).toEqual({ loaded: true, stray: [] });
    expect(env).toEqual({ OPERATOR_URL: "http://betreiber.localhost:3000" });
  });

  it("gesetzte Variablen haben Vorrang vor der Datei", () => {
    const env: NodeJS.ProcessEnv = { APP_URL: "http://localhost:4000" };
    loadLocalEnv(tempRoot({ ".env": "APP_URL=http://localhost:3000\n" }), env);
    expect(env.APP_URL).toBe("http://localhost:4000");
  });

  it("ohne Datei: nichts geladen, nichts geändert", () => {
    const env: NodeJS.ProcessEnv = {};
    expect(loadLocalEnv(tempRoot({}), env)).toEqual({ loaded: false, stray: [] });
    expect(env).toEqual({});
  });

  it("meldet alte Dateien in apps/web, die Next.js sonst still mitliest", () => {
    const root = tempRoot({ "apps/web/.env.local": "X=1\n", "apps/web/.env.development": "Y=1\n" });
    expect(loadLocalEnv(root, {}).stray).toEqual(["apps/web/.env.local", "apps/web/.env.development"]);
  });
});

describe("lokale Skripte lesen die .env im Hauptordner", () => {
  const scriptsOf = (pkg: string): Record<string, string> =>
    JSON.parse(readFileSync(join(repoRoot, "packages", pkg, "package.json"), "utf8")).scripts;

  it.each(["auth", "db"])("packages/%s: jedes tsx-Skript mit --env-file-if-exists=../../.env", (pkg) => {
    const tsx = Object.entries(scriptsOf(pkg)).filter(
      ([name, cmd]) => cmd.startsWith("tsx ") && name !== "dev-server",
    );
    expect(tsx.length).toBeGreaterThan(0);
    for (const [name, cmd] of tsx) {
      expect(cmd, name).toMatch(/^tsx --env-file-if-exists=\.\.\/\.\.\/\.env /);
    }
  });

  it("dev-server nicht: E2E startet ihn mit eigener Umgebung (sonst landen z. B. Demo-Daten in der Test-DB)", () => {
    expect(scriptsOf("db")["dev-server"]).not.toContain("--env-file");
  });
});
