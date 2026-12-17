import { describe, expect, it } from "vitest";
import { parseTheme, themeColor } from "./theme";

describe("Darstellung", () => {
  it("unbekannte Werte folgen dem System", () => {
    expect(parseTheme(undefined)).toBe("system");
    expect(parseTheme("pink")).toBe("system");
    expect(parseTheme("dark")).toBe("dark");
  });

  it("Statusleiste passt zur gewählten Darstellung", () => {
    expect(themeColor("dark")).toEqual([{ color: "#141312" }]);
    expect(themeColor("light")).toEqual([{ color: "#faf9f7" }]);
    expect(themeColor("system")).toHaveLength(2);
  });
});
