/**
 * Nur Entwicklung: WinWorker-Sync mit Mock-Daten gegen die lokale App (`pnpm dev:sync`, `pnpm dev --sync`).
 * Legt bei jedem Start einen frischen Import-Schlüssel für `muster-maler` an (frühere Dev-Schlüssel
 * werden widerrufen) und gibt ihn nur per Umgebung an den Sync-Dienst weiter, nie auf die Konsole.
 *
 *   pnpm dev:sync           # ein Lauf gegen das laufende `pnpm dev`
 *   pnpm dev:sync --watch   # Dauerbetrieb, alle 5 Minuten
 */
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { pnpmCommand } from "../../../scripts/pnpm-command";
import { waitForPort } from "../../../scripts/wait-for-port";
import { connectPostgres, requireOwnerUrl } from "../src/admin";
import { createDevImportKey } from "../src/import-keys";

const { values } = parseArgs({
  options: { watch: { type: "boolean" }, tenant: { type: "string", default: "muster-maler" } },
});

if (process.env.NODE_ENV === "production") {
  console.error("dev-sync ist nur für die Entwicklung.");
  process.exit(1);
}
const appPort = Number(process.env.PORT ?? 3000);
process.env.MIGRATION_DATABASE_URL ??= `postgres://postgres:postgres@127.0.0.1:${process.env.PGLITE_PORT ?? 54329}/postgres`;

const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });
let key: string;
try {
  key = await createDevImportKey(db, values.tenant);
} catch (error) {
  console.error(
    `[sync] ${error instanceof Error ? error.message : "Schlüssel konnte nicht angelegt werden"}`,
  );
  console.error("[sync] Läuft `pnpm dev`? Die lokale Datenbank muss erreichbar sein.");
  process.exit(1);
} finally {
  await close();
}

console.log(`[sync] Warte auf die App (Port ${appPort}) …`);
await waitForPort(appPort, 180_000);

const pnpm = pnpmCommand([
  "--filter",
  "@malerhub/sync-winworker",
  "start",
  ...(values.watch ? [] : ["--once"]),
]);
const child = spawn(pnpm.command, pnpm.args, {
  stdio: "inherit",
  shell: pnpm.shell,
  env: {
    ...process.env,
    WINWORKER_SOURCE: "mock",
    MALERHUB_IMPORT_URL: `http://localhost:${appPort}`,
    MALERHUB_IMPORT_API_KEY: key,
    SYNC_INTERVAL_MINUTES: "5",
  },
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  if (!values.watch && code === 0) {
    console.log(
      "[sync] Fertig. Übernahme in Kunden/Baustellen nur mit Hintergrund-Jobs (`pnpm dev --sync` oder JOBS_ENABLED=true).",
    );
  }
  process.exit(code ?? 0);
});
