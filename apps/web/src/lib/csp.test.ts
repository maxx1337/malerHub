import { describe, expect, it } from "vitest";
import { buildCsp, newNonce, nonceFromCsp } from "./csp";

describe("buildCsp", () => {
  it("erlaubt Skripte nur mit Nonce, ohne unsafe-inline und unsafe-eval", () => {
    const csp = buildCsp("abc123", false);
    const script = csp.split("; ").find((d) => d.startsWith("script-src"));
    expect(script).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("worker-src 'self'");
  });

  it("erlaubt unsafe-eval nur in Dev", () => {
    expect(buildCsp("n", true)).toContain("'unsafe-eval'");
    expect(buildCsp("n", false)).not.toContain("'unsafe-eval'");
  });
});

describe("newNonce", () => {
  it("ist Base64, 128 Bit und pro Aufruf neu", () => {
    const a = newNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(newNonce()).not.toBe(a);
  });
});

describe("nonceFromCsp", () => {
  it("liest den Nonce aus der eigenen CSP, sonst nichts", () => {
    const nonce = newNonce();
    expect(nonceFromCsp(buildCsp(nonce, false))).toBe(nonce);
    expect(nonceFromCsp(null)).toBeUndefined();
    expect(nonceFromCsp("default-src 'self'")).toBeUndefined();
  });
});
