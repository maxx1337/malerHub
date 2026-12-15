/**
 * `pnpm dev`: startet PGlite (Postgres-Protokoll, Daten in ./.pgdata) und den
 * Next.js-Dev-Server. Kein Docker nötig. Strg+C beendet beides.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { killTreeCommand } from "./kill-tree";
import { pnpmCommand } from "./pnpm-command";

const dbPort = Number(process.env.PGLITE_PORT ?? 54329);
const databaseUrl = `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`;
const children: ChildProcess[] = [];

function run(name: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  const pnpm = pnpmCommand(args);
  const child = spawn(pnpm.command, pnpm.args, {
    stdio: "inherit",
    shell: pnpm.shell,
    env: { ...process.env, ...env },
  });
  child.on("error", (error) => {
    console.error(`[dev] ${name} konnte nicht starten: ${error.message}`);
    shutdown(1);
  });
  child.on("exit", (code) => {
    console.log(`[dev] ${name} beendet (${code ?? "signal"})`);
    shutdown(code ?? 0);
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
function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    const tree = c.pid !== undefined && c.exitCode === null ? killTreeCommand(c.pid) : null;
    if (tree) spawnSync(tree.command, tree.args, { stdio: "ignore" });
    else c.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

run("db", ["--filter", "@malerhub/db", "dev-server"], { PGLITE_PORT: String(dbPort) });
await waitForPort(dbPort);
run("web", ["--filter", "@malerhub/web", "dev"], {
  DATABASE_URL: databaseUrl,
  DATABASE_POOL_MAX: "1",
  NEXT_TELEMETRY_DISABLED: "1",
});
