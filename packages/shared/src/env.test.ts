import { describe, expect, it } from "vitest";
import { parseServerEnv } from "./env";

describe("parseServerEnv", () => {
  it("akzeptiert gültige Werte und setzt Defaults", () => {
    const env = parseServerEnv({ DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db" });
    expect(env.DATABASE_POOL_MAX).toBe(10);
    expect(env.NODE_ENV).toBe("development");
  });

  it("nennt fehlende Variablen, ohne Werte preiszugeben", () => {
    expect(() => parseServerEnv({ DATABASE_URL: "geheim-kein-url" })).toThrowError(/DATABASE_URL/);
    try {
      parseServerEnv({ DATABASE_URL: "geheim-kein-url" });
    } catch (e) {
      expect(String(e)).not.toContain("geheim");
    }
  });
});
