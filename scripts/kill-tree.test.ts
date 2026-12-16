import { type ChildProcess, spawn } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { killTreeCommand, stopChildren } from "./kill-tree";

describe("killTreeCommand", () => {
  it("Windows: ganzen Prozessbaum per taskkill beenden (sonst laufen next/PGlite verwaist weiter)", () => {
    expect(killTreeCommand(4372, "win32")).toEqual({
      command: "taskkill",
      args: ["/T", "/F", "/PID", "4372"],
    });
  });

  it("andere Systeme: kein taskkill, Signal an den Kindprozess genügt", () => {
    expect(killTreeCommand(4372, "linux")).toBeNull();
    expect(killTreeCommand(4372, "darwin")).toBeNull();
  });
});

describe("stopChildren", () => {
  const started: ChildProcess[] = [];
  afterEach(() => {
    for (const c of started.splice(0)) if (c.exitCode === null && c.signalCode === null) c.kill("SIGKILL");
  });

  // Kindprozess wie der PGlite-Server: räumt nach dem Ende von stdin kurz auf und beendet sich dann selbst.
  function startNode(script: string) {
    const child = spawn(process.execPath, ["-e", script], { stdio: ["pipe", "ignore", "ignore"] });
    started.push(child);
    const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));
    return { child, exited };
  }

  it("Windows: Prozess darf sich nach Ende von stdin selbst sauber beenden, kein taskkill", async () => {
    const db = startNode(
      'process.stdin.on("end", () => setTimeout(() => process.exit(0), 300)); process.stdin.resume();',
    );
    const forced: unknown[] = [];

    await stopChildren([db.child], { platform: "win32", graceMs: 5_000, forceKill: (t) => forced.push(t) });

    expect(await db.exited).toBe(0);
    expect(forced).toEqual([]);
  });

  it("Windows: Prozess, der nach der Wartezeit noch läuft, wird per taskkill beendet", async () => {
    const stuck = startNode("setInterval(() => {}, 1000);");
    const forced: { command: string; args: string[] }[] = [];

    await stopChildren([stuck.child], { platform: "win32", graceMs: 200, forceKill: (t) => forced.push(t) });

    expect(forced).toEqual([{ command: "taskkill", args: ["/T", "/F", "/PID", String(stuck.child.pid)] }]);
  });
});
