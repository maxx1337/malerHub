import { describe, expect, it } from "vitest";
import { ACCENT_SURFACES, accentCss, accentPalette, contrast, MIN_CONTRAST } from "./brand-accent";

const COLORS = {
  weiß: "#ffffff",
  schwarz: "#000000",
  gelb: "#ffff00",
  grün: "#00a651",
  blau: "#0033cc",
  grau: "#808080",
  oxidrot: "#a13e25",
};

describe("Akzentfarbe des Betriebs", () => {
  it("rechnet Kontraste nach WCAG", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it.each(Object.entries(COLORS))("%s: lesbar in beiden Darstellungen", (_, color) => {
    for (const mode of ["light", "dark"] as const) {
      const p = accentPalette(color, mode);
      for (const surface of [...Object.values(ACCENT_SURFACES[mode]), p.subtle, p.on]) {
        expect(contrast(p.accent, surface)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
      expect(contrast(p.hover, p.on)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }
  });

  it("behält eine Farbe, die schon lesbar ist", () => {
    expect(accentPalette("#0033cc", "light").accent).toBe("#0033cc");
  });

  it("nur geprüfte Hex-Werte werden CSS, nur Akzent-Tokens", () => {
    for (const bad of [null, "", "red", "#fff", "#FFFFFF", "#a13e25;}body{display:none"]) {
      expect(accentCss(bad)).toBeNull();
    }
    const names = new Set(accentCss("#0033cc")?.match(/--[a-z-]+/g));
    expect([...names].sort()).toEqual(["--accent", "--accent-hover", "--accent-subtle", "--on-accent"]);
  });
});
