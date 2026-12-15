import { describe, expect, it } from "vitest";
import { killTreeCommand } from "./kill-tree";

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
