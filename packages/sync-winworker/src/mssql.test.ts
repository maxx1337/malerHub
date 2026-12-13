import { parseSyncWinworkerEnv } from "@malerhub/shared/env";
import { describe, expect, it } from "vitest";
import { buildMssqlConfig, connectWinWorker } from "./source/mssql";

const env = parseSyncWinworkerEnv({
  WINWORKER_SOURCE: "mssql",
  WINWORKER_SQL_SERVER: "winworker-sql.local",
  WINWORKER_SQL_DATABASE: "WinWorker",
  WINWORKER_SQL_USER: "malerhub_reader",
  WINWORKER_SQL_PASSWORD: "test-passwort",
});

describe("buildMssqlConfig", () => {
  it("verbindet verschlüsselt mit ApplicationIntent=ReadOnly und einer Verbindung", () => {
    const config = buildMssqlConfig(env);
    expect(config.options).toMatchObject({
      readOnlyIntent: true,
      encrypt: true,
      trustServerCertificate: false,
    });
    expect(config.port).toBe(1433);
    expect(config.pool?.max).toBe(1);
  });

  it("nutzt bei benannter Instanz keinen festen Port", () => {
    const config = buildMssqlConfig({ ...env, WINWORKER_SQL_INSTANCE: "WINWORKER" });
    expect(config.options?.instanceName).toBe("WINWORKER");
    expect(config.port).toBeUndefined();
  });
});

describe("connectWinWorker", () => {
  it("verweigert die echte DB, solange Abfragen Platzhalter enthalten", async () => {
    await expect(connectWinWorker(env)).rejects.toThrowError(/noch nicht festgelegt/);
  });

  it("verweigert schreibende Abfragen, bevor eine Verbindung aufgebaut wird", async () => {
    const queries = {
      customers: "SELECT 1",
      sites: "SELECT 1",
      employees: "SELECT 1",
      materials: "DELETE FROM x",
    };
    await expect(connectWinWorker(env, queries)).rejects.toThrowError(/Nur SELECT/);
  });
});
