/**
 * `pnpm dev`: startet PGlite (Postgres-Protokoll, Daten in ./.pgdata) und den
 * Next.js-Dev-Server. Kein Docker nötig. Strg+C beendet beides.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { stopChildren } from "./kill-tree";
import { pnpmCommand } from "./pnpm-command";

const dbPort = Number(process.env.PGLITE_PORT ?? 54329);
const databaseUrl = `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`;
const children: ChildProcess[] = [];

function run(
  name: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
  stdin: "inherit" | "pipe" = "inherit",
) {
  const pnpm = pnpmCommand(args);
  const child = spawn(pnpm.command, pnpm.args, {
    stdio: [stdin, "inherit", "inherit"],
    shell: pnpm.shell,
    env: { ...process.env, ...env },
  });
  child.on("error", (error) => {
    console.error(`[dev] ${name} konnte nicht starten: ${error.message}`);
    void shutdown(1);
  });
  child.on("exit", (code) => {
    console.log(`[dev] ${name} beendet (${code ?? "signal"})`);
    void shutdown(code ?? 0);
  });
  children.push(child);
}

function waitForPort(port: number, timeoutMs = 60_000): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = createConnection({ port, host: "127.0.0.1" });
      socket.once("connect", () => {
        socket.end();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error(`Port ${port} nicht erreichbar`));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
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
  { PGLITE_PORT: String(dbPort), PGLITE_STOP_ON_STDIN_END: "1" },
  "pipe",
);
await waitForPort(dbPort);
run("web", ["--filter", "@malerhub/web", "dev"], {
  DATABASE_URL: databaseUrl,
  DATABASE_POOL_MAX: "1",
  NEXT_TELEMETRY_DISABLED: "1",
});
