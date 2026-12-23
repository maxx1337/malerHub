import { describe, expect, it } from "vitest";
import { berlinDay } from "./berlin";

describe("berlinDay", () => {
  it("wechselt um Mitternacht deutscher Zeit, Sommer wie Winter", () => {
    expect(berlinDay(new Date("2027-01-04T22:59:00Z"))).toBe("2027-01-04");
    expect(berlinDay(new Date("2027-01-04T23:00:00Z"))).toBe("2027-01-05");
    expect(berlinDay(new Date("2027-07-04T22:00:00Z"))).toBe("2027-07-05");
  });
});
