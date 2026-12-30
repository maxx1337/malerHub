import { describe, expect, it } from "vitest";
import { detectPlatform, iosLayout, passkeyErrorMessage } from "./device";

describe("detectPlatform", () => {
  it("erkennt iPhone und Android", () => {
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148")).toBe(
      "ios",
    );
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 15; Pixel 7) Chrome/140 Mobile")).toBe("android");
    expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("other");
  });
});

describe("iosLayout", () => {
  const ua = (os: string, version?: string) =>
    `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)${
      version ? ` Version/${version}` : ""
    } Mobile/15E148 Safari/604.1`;

  it("ab iOS 27: Seitenmenü in der Adressleiste", () => {
    expect(iosLayout(ua("18_6", "27.0"))).toBe("menu");
    expect(iosLayout(ua("18_6", "27.1"))).toBe("menu");
  });

  it("iOS 26: Safari meldet OS 18_6, die echte Version steht in Version/26", () => {
    expect(iosLayout(ua("18_6", "26.0"))).toBe("compact");
    expect(iosLayout(ua("18_6", "26.2"))).toBe("compact");
  });

  it("bis iOS 18: Teilen-Symbol in der Leiste", () => {
    expect(iosLayout(ua("18_5", "18.5"))).toBe("classic");
    expect(iosLayout(ua("17_4", "17.4"))).toBe("classic");
  });

  it("ohne Safari-Version (z. B. Chrome): die Systemversion zählt, außer beim mehrdeutigen OS 18", () => {
    expect(iosLayout(ua("17_4"))).toBe("classic");
    expect(iosLayout(ua("26_1"))).toBe("compact");
    expect(iosLayout(ua("27_0"))).toBe("menu");
    expect(iosLayout(ua("18_6"))).toBeNull();
    expect(iosLayout("Mozilla/5.0 (iPhone) Mobile/15E148")).toBeNull();
  });
});

describe("passkeyErrorMessage", () => {
  it("übersetzt typische Fehler in einfache Sprache", () => {
    expect(passkeyErrorMessage({ code: "INVITE_INVALID" })).toMatch(/neuen Link/);
    expect(passkeyErrorMessage({ name: "NotAllowedError" })).toMatch(/abgebrochen/);
    expect(passkeyErrorMessage(null)).toMatch(/nicht geklappt/);
  });
});
