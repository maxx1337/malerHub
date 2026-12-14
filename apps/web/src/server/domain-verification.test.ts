import { describe, expect, it, vi } from "vitest";
import { hasVerificationRecord, newVerificationToken } from "./domain-verification";

describe("TXT-Prüfung eigene Adresse", () => {
  it("fragt _malerhub-verify.<host> und erkennt den Wert, auch in Stücken", async () => {
    const token = newVerificationToken();
    const resolve = vi.fn(async () => [["v=spf1 -all"], [token.slice(0, 10), token.slice(10)]]);
    expect(await hasVerificationRecord("app.betrieb.test", token, resolve)).toBe(true);
    expect(resolve).toHaveBeenCalledWith("_malerhub-verify.app.betrieb.test");
  });

  it("falscher Wert oder DNS-Fehler: nicht bestätigt", async () => {
    expect(await hasVerificationRecord("a.test", "x", async () => [["y"]])).toBe(false);
    const missing = async () => {
      throw Object.assign(new Error("queryTxt ENOTFOUND"), { code: "ENOTFOUND" });
    };
    expect(await hasVerificationRecord("a.test", "x", missing)).toBe(false);
  });

  it("Werte sind zufällig", () => {
    expect(newVerificationToken()).not.toBe(newVerificationToken());
    expect(newVerificationToken()).toMatch(/^malerhub-[A-Za-z0-9_-]{24}$/);
  });
});
