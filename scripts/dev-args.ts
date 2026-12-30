import { DEV_DATA_ENCRYPTION_KEY } from "../packages/shared/src/photo-crypto";

/** Schalter von `pnpm dev`. */
export interface DevOptions {
  /** WinWorker-Sync mit Mock-Daten mitstarten (und Hintergrund-Jobs einschalten). */
  sync: boolean;
  /** Demo-Daten laden (`packages/db/src/demo.ts`). */
  demo: boolean;
}

export const DEV_USAGE = "Aufruf: pnpm dev [--demo] [--sync]";

export function parseDevArgs(argv: string[]): DevOptions | { error: string } {
  const options: DevOptions = { sync: false, demo: false };
  for (const arg of argv) {
    // `pnpm dev -- --sync` reicht das `--` mit durch.
    if (arg === "--") continue;
    if (arg === "--sync") options.sync = true;
    else if (arg === "--demo") options.demo = true;
    else return { error: `Unbekannter Schalter: ${arg}. ${DEV_USAGE}` };
  }
  return options;
}

/** Zusätzliche Umgebung für DB-Server und App je nach Schaltern. */
export function devEnv(
  options: DevOptions,
  current: NodeJS.ProcessEnv = {},
): { db: NodeJS.ProcessEnv; web: NodeJS.ProcessEnv } {
  // Führerscheinfotos werden nur verschlüsselt gespeichert, DB (Demo-Fotos) und App brauchen denselben Schlüssel.
  const key = { DATA_ENCRYPTION_KEY: current.DATA_ENCRYPTION_KEY || DEV_DATA_ENCRYPTION_KEY };
  return {
    db: options.demo ? { ...key, PGLITE_DEMO: "1" } : key,
    // Ohne Jobs bliebe ein Import im Staging: `winworker-apply` übernimmt ihn in Kunden/Baustellen.
    web: options.sync ? { ...key, JOBS_ENABLED: "true" } : key,
  };
}
