/**
 * `pnpm dev`: startet PGlite (Postgres-Protokoll, Daten in ./.pgdata) und den
 * Next.js-Dev-Server. Kein Docker nötig. Strg+C beendet alles.
 *
 *   pnpm dev --demo   # zusätzlich Demo-Daten laden (packages/db/src/demo.ts)
 *   pnpm dev --sync   # zusätzlich WinWorker-Sync mit Mock-Daten (alle 5 min), Jobs an
 *
 * Lokale Einstellungen (z. B. OPERATOR_URL, VAPID-Schlüssel) nur in der `.env` im Hauptordner.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { devEnv, parseDevArgs } from "./dev-args";
import { stopChildren } from "./kill-tree";
import { loadLocalEnv } from "./local-env";
import { pnpmCommand } from "./pnpm-command";
import { waitForPort } from "./wait-for-port";

const options = parseDevArgs(process.argv.slice(2));
if ("error" in options) {
  console.error(options.error);
  process.exit(1);
}

// Vor allem anderen: PGLITE_PORT & Co. können aus der .env kommen. Unterprozesse erben process.env.
const localEnv = loadLocalEnv(fileURLToPath(new URL("..", import.meta.url)));
for (const path of localEnv.stray) {
  console.warn(
    `[dev] ${path} wird nicht mehr verwendet. Next.js liest sie noch mit, die .env im Hauptordner hat Vorrang. ` +
      "Werte dorthin übernehmen und die Datei löschen.",
  );
}

// Erst nach der .env: ein dort gesetzter DATA_ENCRYPTION_KEY gilt.
const env = devEnv(options, process.env);

const dbPort = Number(process.env.PGLITE_PORT ?? 54329);
const databaseUrl = `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`;
const children: ChildProcess[] = [];

function run(
  name: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
  stdin: "inherit" | "pipe" = "inherit",
  /** Beendet sich ein nicht wesentlicher Prozess (Sync), laufen DB und App weiter. */
  essential = true,
) {
  const pnpm = pnpmCommand(args);
  const child = spawn(pnpm.command, pnpm.args, {
    stdio: [stdin, "inherit", "inherit"],
    shell: pnpm.shell,
    env: { ...process.env, ...env },
  });
  child.on("error", (error) => {
    console.error(`[dev] ${name} konnte nicht starten: ${error.message}`);
    if (essential) void shutdown(1);
  });
  child.on("exit", (code) => {
    console.log(`[dev] ${name} beendet (${code ?? "signal"})`);
    if (essential) void shutdown(code ?? 0);
  });
  children.push(child);
}

let stopping = false;
async function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  await stopChildren(children, {
    forceKill: (tree) => spawnSync(tree.command, tree.args, { stdio: "ignore" }),
  });
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));

// stdin als Pipe: schließt dev.ts sie, beendet sich der DB-Server sauber (auch unter Windows).
run(
  "db",
  ["--filter", "@malerhub/db", "dev-server"],
  { PGLITE_PORT: String(dbPort), PGLITE_STOP_ON_STDIN_END: "1", ...env.db },
  "pipe",
);
await waitForPort(dbPort);
run("web", ["--filter", "@malerhub/web", "dev"], {
  DATABASE_URL: databaseUrl,
  DATABASE_POOL_MAX: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  ...env.web,
});
if (options.sync) {
  // Legt einen frischen Dev-Schlüssel an und wartet selbst auf die App.
  run(
    "sync",
    ["--filter", "@malerhub/db", "dev-sync", "--watch"],
    { MIGRATION_DATABASE_URL: databaseUrl },
    "inherit",
    false,
  );
}
