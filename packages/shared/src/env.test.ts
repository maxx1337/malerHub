import { describe, expect, it } from "vitest";
import { parseServerEnv, parseSyncWinworkerEnv } from "./env";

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

describe("parseSyncWinworkerEnv", () => {
  it("Standard ist die Mock-Quelle ohne Zugangsdaten", () => {
    const env = parseSyncWinworkerEnv({});
    expect(env.WINWORKER_SOURCE).toBe("mock");
    expect(env.SYNC_INTERVAL_MINUTES).toBe(30);
    expect(env.WINWORKER_SQL_TRUST_SERVER_CERT).toBe(false);
  });

  it("verlangt bei mssql die Verbindungsdaten", () => {
    expect(() => parseSyncWinworkerEnv({ WINWORKER_SOURCE: "mssql" })).toThrowError(
      /WINWORKER_SQL_SERVER, WINWORKER_SQL_DATABASE, WINWORKER_SQL_USER, WINWORKER_SQL_PASSWORD/,
    );
  });

  it("erlaubt HTTP nur für localhost", () => {
    expect(() => parseSyncWinworkerEnv({ MALERHUB_IMPORT_URL: "http://app.example.test" })).toThrowError(
      /MALERHUB_IMPORT_URL/,
    );
    expect(parseSyncWinworkerEnv({ MALERHUB_IMPORT_URL: "http://localhost:3000" }).MALERHUB_IMPORT_URL).toBe(
      "http://localhost:3000",
    );
  });
});
