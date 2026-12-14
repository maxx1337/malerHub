import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("begrenzt pro Schlüssel und Zeitfenster", () => {
    let t = 0;
    const limiter = createRateLimiter({ max: 2, windowMs: 60_000, now: () => t });
    expect(limiter.hit("a")).toBeNull();
    expect(limiter.hit("a")).toBeNull();
    t = 15_000;
    expect(limiter.hit("a")).toBe(45);
    expect(limiter.hit("b")).toBeNull();
    t = 60_000;
    expect(limiter.hit("a")).toBeNull();
  });
});
