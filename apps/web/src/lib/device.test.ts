import { describe, expect, it } from "vitest";
import { detectPlatform, passkeyErrorMessage } from "./device";

describe("detectPlatform", () => {
  it("erkennt iPhone und Android", () => {
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148")).toBe(
      "ios",
    );
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 15; Pixel 7) Chrome/140 Mobile")).toBe("android");
    expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("other");
  });
});

describe("passkeyErrorMessage", () => {
  it("übersetzt typische Fehler in einfache Sprache", () => {
    expect(passkeyErrorMessage({ code: "INVITE_INVALID" })).toMatch(/neuen Link/);
    expect(passkeyErrorMessage({ name: "NotAllowedError" })).toMatch(/abgebrochen/);
    expect(passkeyErrorMessage(null)).toMatch(/nicht geklappt/);
  });
});
