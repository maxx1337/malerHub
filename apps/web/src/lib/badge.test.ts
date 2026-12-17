import { describe, expect, it, vi } from "vitest";
import { applyBadge } from "./badge";

describe("applyBadge", () => {
  it("setzt positive Werte und löscht bei 0", async () => {
    const nav = { setAppBadge: vi.fn(async () => {}), clearAppBadge: vi.fn(async () => {}) };
    await applyBadge(3.7, nav);
    expect(nav.setAppBadge).toHaveBeenCalledWith(3);
    await applyBadge(0, nav);
    expect(nav.clearAppBadge).toHaveBeenCalledOnce();
  });

  it("ohne Badging API passiert nichts, Fehler werden geschluckt", async () => {
    await expect(applyBadge(2, {})).resolves.toBeUndefined();
    const failing = { setAppBadge: vi.fn(async () => Promise.reject(new Error("NotAllowedError"))) };
    await expect(applyBadge(2, failing)).resolves.toBeUndefined();
  });
});
