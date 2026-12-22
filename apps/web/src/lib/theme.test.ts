import { describe, expect, it } from "vitest";
import { parseTheme, themeColor } from "./theme";

describe("Darstellung", () => {
  it("unbekannte Werte folgen dem System", () => {
    expect(parseTheme(undefined)).toBe("system");
    expect(parseTheme("pink")).toBe("system");
    expect(parseTheme("dark")).toBe("dark");
  });

  it("Statusleiste passt zur gewählten Darstellung", () => {
    expect(themeColor("dark")).toEqual([{ color: "#10151a" }]);
    expect(themeColor("light")).toEqual([{ color: "#f5f7f9" }]);
    expect(themeColor("system")).toHaveLength(2);
  });
});
