import { describe, expect, it } from "vitest";
import { pnpmCommand } from "./pnpm-command";

const args = ["--filter", "@malerhub/db", "dev-server"];
const node = "C:\\Program Files\\nodejs\\node.exe";

describe("pnpmCommand", () => {
  it("Windows: pnpm-Skript über Node starten statt pnpm.cmd (sonst spawn ENOENT)", () => {
    const env = { npm_execpath: "C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\pnpm\\bin\\pnpm.cjs" };
    expect(pnpmCommand(args, env, "win32", node)).toEqual({
      command: node,
      args: [env.npm_execpath, ...args],
      shell: false,
    });
  });

  it("eigenständiges pnpm (pnpm.exe) direkt starten", () => {
    const env = { npm_execpath: "C:\\tools\\pnpm.exe" };
    expect(pnpmCommand(args, env, "win32", node)).toEqual({ command: env.npm_execpath, args, shell: false });
  });

  it("ohne npm_execpath: Windows über die Shell, sonst direkt", () => {
    expect(pnpmCommand(args, {}, "win32", node)).toEqual({ command: "pnpm", args, shell: true });
    expect(pnpmCommand(args, {}, "linux", node)).toEqual({ command: "pnpm", args, shell: false });
    // npm statt pnpm (z. B. `npm run dev`): nicht als pnpm verwenden.
    expect(pnpmCommand(args, { npm_execpath: "/usr/lib/npm-cli.js" }, "linux", node).command).toBe("pnpm");
  });
});
