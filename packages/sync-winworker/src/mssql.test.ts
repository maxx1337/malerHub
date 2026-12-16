import { parseSyncWinworkerEnv } from "@malerhub/shared/env";
import sql from "mssql";
import { describe, expect, it } from "vitest";
import {
  buildMssqlConfig,
  connectWinWorker,
  databasesToCheck,
  missingDatabases,
  withoutData,
} from "./source/mssql";
import { buildWinworkerQueries, winworkerTenantFromDatabase } from "./source/queries";

const env = parseSyncWinworkerEnv({
  WINWORKER_SOURCE: "mssql",
  WINWORKER_SQL_SERVER: "winworker-sql.local",
  WINWORKER_SQL_DATABASE: "WinWorker_Projekte_Standard",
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

describe("WinWorker-Mandant", () => {
  it("kommt aus WINWORKER_SQL_DATABASE", () => {
    expect(winworkerTenantFromDatabase("WinWorker_Projekte_Standard")).toBe("Standard");
    expect(winworkerTenantFromDatabase("WinWorker_Personal_Zweitmandant")).toBe("Zweitmandant");
  });

  it("Mandantennamen vergibt der Betrieb: auch Unterstrich, Bindestrich, Umlaute", () => {
    expect(winworkerTenantFromDatabase("WinWorker_Projekte_Zweitmandant")).toBe("Zweitmandant");
    expect(winworkerTenantFromDatabase("WinWorker_Projekte_Zweit_Mandant")).toBe("Zweit_Mandant");
    expect(winworkerTenantFromDatabase("WinWorker_Projekte_Beispiel-Bau")).toBe("Beispiel-Bau");
    expect(buildWinworkerQueries("Zweit_Mandant").sites).toContain(
      "[WinWorker_Projekte_Zweit_Mandant].dbo.Projekte",
    );
  });

  it.each([
    "WinWorker",
    "WinWorker_Projekte",
    "Projekte_Standard",
    "WinWorker_Projekte_Std]x",
    "WinWorker_Projekte_Zweit Mandant",
    "WinWorker_Projekte_a'b",
  ])("verweigert DB-Namen ohne Mandant: %j", (name) => {
    expect(() => winworkerTenantFromDatabase(name)).toThrow(/WinWorker_<Modul>_<Mandant>/);
  });

  it("Abfragen lesen nur aus den DBs dieses Mandanten", () => {
    const queries = Object.values(buildWinworkerQueries("Zweitmandant")).join("\n");
    const databases = [...queries.matchAll(/\[(WinWorker_[^\]]+)\]/g)].map((m) => m[1]);
    expect(new Set(databases)).toEqual(
      new Set([
        "WinWorker_Adressen_Zweitmandant",
        "WinWorker_Projekte_Zweitmandant",
        "WinWorker_Personal_Zweitmandant",
        "WinWorker_Positionen_Zweitmandant",
        "WinWorker_Stammdaten_Zweitmandant",
      ]),
    );
    expect(queries).not.toContain("Standard");
  });

  it("Material: nur Artikel aus Materialpositionen, nicht der ganze Artikelstamm", () => {
    const { materials } = buildWinworkerQueries("Standard");
    expect(materials).toContain("a.StammIndex IN (");
    expect(materials).toContain("[WinWorker_Positionen_Standard].dbo.AngPos_Material");
    expect(materials).toContain("m.StammIndex > 0");
    expect(materials).toContain("HAVING COUNT(DISTINCT m.PrjIndex) >= 2");
  });

  it("meldet fehlende WinWorker-DBs mit Namen (z. B. Adressen gibt es nur einmal, als _Standard)", () => {
    const required = databasesToCheck({ ...env, WINWORKER_SQL_DATABASE: "WinWorker_Projekte_Zweitmandant" });
    expect(
      missingDatabases(required, ["WinWorker_Projekte_Zweitmandant", "WinWorker_Personal_Zweitmandant"]),
    ).toEqual([
      "WinWorker_Adressen_Zweitmandant",
      "WinWorker_Positionen_Zweitmandant",
      "WinWorker_Stammdaten_Zweitmandant",
    ]);
    expect(missingDatabases(databasesToCheck(env), databasesToCheck(env))).toEqual([]);
  });

  it("Rechte werden in jeder genutzten DB geprüft, nicht nur in der verbundenen", () => {
    expect(databasesToCheck(env)).toEqual([
      "WinWorker_Projekte_Standard",
      "WinWorker_Adressen_Standard",
      "WinWorker_Personal_Standard",
      "WinWorker_Positionen_Standard",
      "WinWorker_Stammdaten_Standard",
    ]);
  });
});

describe("withoutData", () => {
  it("nennt bei gescheiterter Anmeldung die DB als mögliche Ursache, ohne den Servertext", () => {
    const error = withoutData(new sql.ConnectionError("Login failed for user 'x'.", "ELOGIN"), "Verbindung");
    expect(error.message).toContain("ELOGIN");
    expect(error.message).toContain("WINWORKER_SQL_DATABASE");
    expect(error.message).not.toContain("Login failed");
  });
});

describe("connectWinWorker", () => {
  it("verweigert die echte DB, solange Abfragen Platzhalter enthalten", async () => {
    const queries = {
      customers: "SELECT k.TODO_Id AS external_id FROM dbo.TODO_Kunden AS k",
      sites: "SELECT 1",
      employees: "SELECT 1",
      materials: "SELECT 1",
    };
    await expect(connectWinWorker(env, queries)).rejects.toThrow(/noch nicht festgelegt/);
  });

  it("verweigert schreibende Abfragen, bevor eine Verbindung aufgebaut wird", async () => {
    const queries = {
      customers: "SELECT 1",
      sites: "SELECT 1",
      employees: "SELECT 1",
      materials: "DELETE FROM x",
    };
    await expect(connectWinWorker(env, queries)).rejects.toThrow(/Nur SELECT/);
  });

  it("verweigert eine DB ohne WinWorker-Mandant, bevor eine Verbindung aufgebaut wird", async () => {
    await expect(connectWinWorker({ ...env, WINWORKER_SQL_DATABASE: "WinWorker" })).rejects.toThrow(
      /WinWorker_<Modul>_<Mandant>/,
    );
  });
});
