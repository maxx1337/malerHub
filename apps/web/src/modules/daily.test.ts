import { describe, expect, it } from "vitest";
import { dailyDue, forgetDaily, markDailyDone } from "./daily";

describe("täglicher Aufräumschritt", () => {
  it("fällig beim ersten Mal, dann erst nach 24 Stunden oder nach `forgetDaily`", () => {
    const scope = {};
    const at = (hours: number) => new Date(Date.UTC(2027, 0, 1) + hours * 3_600_000);
    expect(dailyDue(scope, "a", at(0))).toBe(true);
    markDailyDone(scope, "a", at(0));
    expect(dailyDue(scope, "a", at(23))).toBe(false);
    expect(dailyDue(scope, "b", at(23))).toBe(true);
    expect(dailyDue(scope, "a", at(24))).toBe(true);
    forgetDaily(scope, "a");
    expect(dailyDue(scope, "a", at(1))).toBe(true);
  });
});
