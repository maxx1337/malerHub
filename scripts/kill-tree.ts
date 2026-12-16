/**
 * Wie gestartete Kindprozesse samt ihrer Nachfahren beendet werden.
 * Unter Windows beendet `child.kill()` nur genau diesen Prozess (TerminateProcess): pnpm stirbt,
 * aber `next dev` bzw. der PGlite-Server laufen verwaist weiter und halten Port 3000/54329 belegt.
 * Dort daher `taskkill /T /F` auf den ganzen Baum. Sonst genügt das Signal (null).
 */
import type { ChildProcess } from "node:child_process";

export function killTreeCommand(
  pid: number,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } | null {
  if (platform !== "win32") return null;
  return { command: "taskkill", args: ["/T", "/F", "/PID", String(pid)] };
}

function running(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (!running(child)) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Kindprozesse beenden. Zuerst wird stdin geschlossen (der PGlite-Server schließt darauf die
 * Datenbank sauber, siehe `PGLITE_STOP_ON_STDIN_END`). Unter Windows bekommen die Prozesse dann
 * `graceMs` Zeit, sich selbst zu beenden; erst danach wird der Baum hart beendet. Ein sofortiges
 * `taskkill /F` lässt `.pgdata` ohne gültigen Checkpoint zurück, PGlite startet dann nicht mehr.
 */
export async function stopChildren(
  children: ChildProcess[],
  options: {
    platform?: NodeJS.Platform;
    graceMs?: number;
    forceKill: (tree: { command: string; args: string[] }) => void;
  },
): Promise<void> {
  const platform = options.platform ?? process.platform;
  const graceMs = options.graceMs ?? 5_000;
  for (const c of children) c.stdin?.end();
  if (platform !== "win32") {
    for (const c of children) if (running(c)) c.kill("SIGTERM");
    return;
  }
  await Promise.all(children.map((c) => waitForExit(c, graceMs)));
  for (const c of children) {
    const tree = c.pid !== undefined && running(c) ? killTreeCommand(c.pid, platform) : null;
    if (tree) options.forceKill(tree);
  }
}
