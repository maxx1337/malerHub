import { describe, expect, it } from "vitest";
import { initials } from "./initials";

describe("initials", () => {
  it.each([
    ["Anna Wolf", "AW"],
    ["Gerd Geschäftsführung", "GG"],
    ["Gerd von der Muster", "GM"],
    ["Ömer  Şahin ", "ÖŞ"],
    ["Mia Test-Beispiel", "MB"],
    ["élise (Büro)", "É"],
    ["Madonna", "M"],
    ["", ""],
  ])("%s → %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
