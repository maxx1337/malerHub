import { describe, expect, it } from "vitest";
import { buildWinworkerQueries, queriesConfigured } from "./source/queries";
import {
  assertNoWritableObjects,
  assertReadOnlyPermissions,
  assertReadOnlyQuery,
  myPermissionsQuery,
  writableObjectsQuery,
} from "./source/read-only";

describe("assertReadOnlyQuery", () => {
  it.each([
    "SELECT a AS external_id FROM dbo.T",
    "  with x AS (SELECT 1 AS a) SELECT a FROM x",
    myPermissionsQuery("WinWorker_Projekte_Standard"),
    "SELECT t.[Set] AS external_id FROM dbo.T AS t WHERE t.Status <> 'Delete; --'",
  ])("erlaubt Lesen: %s", (q) => {
    expect(() => assertReadOnlyQuery(q)).not.toThrow();
  });

  it.each([
    ["UPDATE dbo.T SET a = 1", /Nur SELECT/],
    ["EXEC sp_who", /Nur SELECT/],
    ["SELECT 1; DELETE FROM dbo.T", /Mehrfachanweisungen/],
    ["SELECT 1 -- Kommentar", /Kommentare/],
    ["SELECT 1 /* x */", /Kommentare/],
    ["SELECT a INTO dbo.Kopie FROM dbo.T", /INTO/],
    ["WITH x AS (SELECT 1 AS a) DELETE FROM x", /DELETE/],
    ["SELECT * FROM OPENROWSET('x', 'y', 'z')", /OPENROWSET/],
    ["SELECT a FROM dbo.T WHERE 1 = (SELECT 1 FROM sys.xp_cmdshell)", /XP_CMDSHELL/],
    ["select a from t where exists (select 1) merge into t", /MERGE/],
    ["SELECT 'x'; DELETE FROM dbo.T", /Mehrfachanweisungen/],
    ["SELECT [a]]; DELETE FROM dbo.T]", /Mehrfachanweisungen/],
  ])("verbietet: %s", (q, error) => {
    expect(() => assertReadOnlyQuery(q)).toThrowError(error);
  });

  it("alle WinWorker-Abfragen sind reine Leseabfragen", () => {
    for (const q of Object.values(buildWinworkerQueries("Standard"))) {
      expect(() => assertReadOnlyQuery(q)).not.toThrow();
    }
  });

  it("Platzhalter werden erkannt, die festgelegten Abfragen enthalten keine", () => {
    expect(queriesConfigured(buildWinworkerQueries("Standard"))).toBe(true);
    expect(
      queriesConfigured({
        customers: "SELECT k.TODO_Id FROM dbo.TODO_Kunden AS k",
        sites: "SELECT 1",
        employees: "SELECT 1",
        materials: "SELECT 1",
        assignments: "SELECT 1",
        siteContacts: "SELECT 1",
        siteItems: "SELECT 1",
        siteMaterials: "SELECT 1",
      }),
    ).toBe(false);
    expect(
      queriesConfigured({
        customers: "SELECT 1",
        sites: "SELECT 1",
        employees: "SELECT 1",
        materials: "SELECT 1",
        assignments: "SELECT 1",
        siteContacts: "SELECT 1",
        siteItems: "SELECT 1",
        siteMaterials: "SELECT 1",
      }),
    ).toBe(true);
  });
});

describe("assertReadOnlyPermissions", () => {
  it("akzeptiert db_datareader-ähnliche Rechte", () => {
    expect(() =>
      assertReadOnlyPermissions(["CONNECT", "SELECT", "VIEW DEFINITION", "SHOWPLAN"]),
    ).not.toThrow();
  });

  it.each([
    [["CONNECT", "SELECT", "INSERT"], /INSERT/],
    [["CONNECT", "SELECT", "EXECUTE"], /EXECUTE/],
    [["CONNECT", "SELECT", "CONTROL", "ALTER", "DELETE"], /ALTER, CONTROL, DELETE/],
  ])("bricht bei Schreibrechten ab: %j", (perms, error) => {
    expect(() => assertReadOnlyPermissions(perms)).toThrowError(error);
  });

  it("akzeptiert Leserechte nur auf einzelnen Tabellen (kein SELECT auf Datenbankebene)", () => {
    expect(() => assertReadOnlyPermissions(["CONNECT"])).not.toThrow();
  });
});

describe("Rechte-Abfragen pro Datenbank", () => {
  it("prüfen die genannte Datenbank über dreiteilige Namen", () => {
    expect(myPermissionsQuery("WinWorker_Adressen_Standard")).toContain(
      "[WinWorker_Adressen_Standard].sys.fn_my_permissions",
    );
    const writable = writableObjectsQuery("WinWorker_Adressen_Standard");
    expect(writable).toContain("FROM [WinWorker_Adressen_Standard].sys.objects");
    expect(writable).toContain("N'[WinWorker_Adressen_Standard].' + QUOTENAME(s.name)");
  });

  it("prüft auch als System-Objekt markierte Prozeduren (WinWorker hat dt_* mit is_ms_shipped = 1)", () => {
    const writable = writableObjectsQuery("WinWorker_Adressen_Standard");
    expect(writable).not.toContain("is_ms_shipped");
    expect(writable).toContain("s.name <> N'sys'");
  });

  it("erlaubt DB-Namen mit Unterstrich, Bindestrich und Umlauten", () => {
    expect(myPermissionsQuery("WinWorker_Projekte_Bäckerei-Bau")).toContain(
      "[WinWorker_Projekte_Bäckerei-Bau].sys",
    );
  });

  it.each(["WinWorker]; DROP TABLE x --", "Win Worker", "", "a.b", "a'b"])(
    "verweigert DB-Namen %j",
    (name) => {
      expect(() => myPermissionsQuery(name)).toThrowError(/Ungültiger Datenbankname/);
      expect(() => writableObjectsQuery(name)).toThrowError(/Ungültiger Datenbankname/);
    },
  );
});

describe("assertNoWritableObjects", () => {
  it("bricht ab, sobald auf ein Objekt geschrieben werden darf", () => {
    expect(() => assertNoWritableObjects(0)).not.toThrow();
    expect(() => assertNoWritableObjects(3)).toThrowError(/3-mal/);
  });
});
