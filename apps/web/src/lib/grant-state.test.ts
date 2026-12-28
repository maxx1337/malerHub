import type { GrantablePermission } from "@malerhub/db";
import { describe, expect, it } from "vitest";
import { type GrantRule, type GrantSelection, grantChanges, grantState } from "./grant-state";

const view: GrantRule = { permission: "reports.view", impliedBy: ["reports.manage"] };
const manage: GrantRule = { permission: "reports.manage", impliedBy: [] };
const rules = [view, manage];
const selection = (
  checked: GrantablePermission[],
  saved: GrantablePermission[],
  rest: Partial<GrantSelection> = {},
): GrantSelection => ({ checked: new Set(checked), saved, base: [], inherited: [], ...rest });
const names = (s: GrantSelection) => {
  const { added, removed } = grantChanges(rules, s);
  return { added: added.map((r) => r.permission), removed: removed.map((r) => r.permission) };
};

describe("Zustand eines Rechts", () => {
  it("unterscheidet Grundrecht, Rolle, eingeschlossen und eigene Auswahl", () => {
    expect(grantState(view, selection([], [], { base: ["reports.view"] }))).toBe("base");
    expect(grantState(view, selection([], [], { inherited: ["reports.view"] }))).toBe("role");
    expect(grantState(view, selection(["reports.manage"], []))).toBe("implied");
    expect(grantState(manage, selection(["reports.manage"], []))).toBe("added");
    expect(grantState(manage, selection(["reports.manage"], ["reports.manage"]))).toBe("own");
    expect(grantState(manage, selection([], ["reports.manage"]))).toBe("removed");
    expect(grantState(manage, selection([], []))).toBe("off");
  });

  it("nennt auch eingeschlossene Rechte als Auswirkung", () => {
    expect(names(selection(["reports.manage"], []))).toEqual({
      added: ["reports.view", "reports.manage"],
      removed: [],
    });
    expect(names(selection([], ["reports.manage"]))).toEqual({
      added: [],
      removed: ["reports.view", "reports.manage"],
    });
  });

  it("keine Änderung, wenn das Recht schon anders vorhanden ist", () => {
    expect(names(selection(["reports.view", "reports.manage"], ["reports.manage"]))).toEqual({
      added: [],
      removed: [],
    });
    expect(names(selection([], ["reports.manage"], { base: ["reports.view"] })).removed).toEqual([
      "reports.manage",
    ]);
  });
});
