import { describe, expect, it } from "vitest";
import { berlinDay, formatDate, formatDateTime } from "./berlin";

describe("berlinDay", () => {
  it("wechselt um Mitternacht deutscher Zeit, Sommer wie Winter", () => {
    expect(berlinDay(new Date("2027-01-04T22:59:00Z"))).toBe("2027-01-04");
    expect(berlinDay(new Date("2027-01-04T23:00:00Z"))).toBe("2027-01-05");
    expect(berlinDay(new Date("2027-07-04T22:00:00Z"))).toBe("2027-07-05");
  });
});

describe("formatDate / formatDateTime", () => {
  it("immer zweistellig mit vierstelligem Jahr in deutscher Zeit", () => {
    const at = new Date("2027-01-04T23:05:00Z");
    expect(formatDate(at)).toBe("05.01.2027");
    expect(formatDateTime(at)).toBe("05.01.2027, 00:05");
  });
});
