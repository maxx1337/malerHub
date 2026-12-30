/**
 * Lokale Konfiguration für die Entwicklung: genau eine Datei, die `.env` im Hauptordner
 * (Vorlage `.env.example`). `pnpm dev` lädt sie hier und reicht sie an DB-Server und App weiter,
 * die lokalen Skripte in `packages/auth` und `packages/db` laden sie selbst
 * (`tsx --env-file-if-exists=../../.env`, Strukturtest `local-env.test.ts`).
 *
 * Produktion nutzt sie nie: Dort setzt Compose die Umgebung (`.env` der Instanz), und die
 * Provider-Skripte laufen gebündelt im Container (Dienst `tool` in `server/compose.yaml`).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

/** Dateien, die `next dev` in `apps/web` zusätzlich lesen würde. Lokal nicht mehr verwenden. */
export const STRAY_WEB_ENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local"];

export interface LocalEnvResult {
  /** `.env` im Hauptordner gefunden und geladen. */
  loaded: boolean;
  /** Alte Dateien in `apps/web` (relativ zum Hauptordner), die Next.js noch mitliest. */
  stray: string[];
}

/**
 * Lädt `<root>/.env` in `env`. Bereits gesetzte Variablen haben Vorrang (wie `node --env-file`),
 * so bleibt `FOO=… pnpm dev` möglich.
 */
export function loadLocalEnv(root: string, env: NodeJS.ProcessEnv = process.env): LocalEnvResult {
  const file = join(root, ".env");
  const loaded = existsSync(file);
  if (loaded) {
    for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) {
      if (env[key] === undefined && value !== undefined) env[key] = value;
    }
  }
  const stray = STRAY_WEB_ENV_FILES.map((name) => `apps/web/${name}`).filter((path) =>
    existsSync(join(root, path)),
  );
  return { loaded, stray };
}
