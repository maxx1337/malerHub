import { describe, expect, it } from "vitest";
import { formatDateRange } from "./date-range";

const plain = (s: string | null) => s?.replaceAll("\u00a0", " ") ?? null;

describe("formatDateRange", () => {
  it.each([
    ["2026-12-19", "2026-12-22", "19.–22.12.2026"],
    ["2026-11-28", "2026-12-03", "28.11.2026 – 03.12.2026"],
    ["2026-12-31", "2027-01-10", "31.12.2026 – 10.01.2027"],
    ["2026-12-19", "2027-12-22", "19.12.2026 – 22.12.2027"],
    ["2026-12-03", "2026-12-03", "03.12.2026"],
    ["2026-12-03", null, "ab 03.12.2026"],
    [null, "2026-12-03", "bis 03.12.2026"],
    [null, null, null],
  ])("%s bis %s", (start, end, expected) => {
    expect(plain(formatDateRange(start, end))).toBe(expected);
  });

  it("bricht nicht zwischen „ab“ und Datum um", () => {
    expect(formatDateRange("2026-12-03", null)).toBe("ab\u00a003.12.2026");
  });
});
