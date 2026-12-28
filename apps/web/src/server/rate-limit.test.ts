import { describe, expect, it } from "vitest";
import { clientIp, createRateLimiter } from "./rate-limit";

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

describe("clientIp", () => {
  const ip = (forwarded?: string) =>
    clientIp(
      new Request("http://localhost/", { headers: forwarded ? { "x-forwarded-for": forwarded } : {} }),
    );

  it("nimmt den letzten Eintrag, den der eigene Proxy anhängt", () => {
    expect(ip("198.51.100.1, 203.0.113.7")).toBe("203.0.113.7");
    expect(ip()).toBe("unbekannt");
  });

  it("fasst IPv6 je /64 zusammen, weil ein Anschluss alle Adressen darin nutzen kann", () => {
    expect(ip("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(ip("2001:0DB8:0001:0002:ffff:1:2:3")).toBe(ip("2001:db8:1:2::1"));
    expect(ip("2001:db8:1:3::1")).not.toBe(ip("2001:db8:1:2::1"));
    expect(ip("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(ip("::1")).toBe("0:0:0:0::/64");
  });

  it("behandelt IPv4 in IPv6-Schreibweise wie IPv4", () => {
    expect(ip("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ip("::ffff:203.0.113.8")).not.toBe(ip("::ffff:203.0.113.7"));
  });
});
