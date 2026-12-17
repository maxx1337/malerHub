import type { SyncWinworkerEnv } from "@malerhub/shared/env";
import type { ImportEntity } from "@malerhub/shared/winworker-import";
import sql from "mssql";
import {
  buildWinworkerQueries,
  queriesConfigured,
  WINWORKER_MODULES,
  winworkerDatabase,
  winworkerTenantFromDatabase,
} from "./queries";
import {
  assertNoWritableObjects,
  assertReadOnlyPermissions,
  assertReadOnlyQuery,
  myPermissionsQuery,
  writableObjectsQuery,
} from "./read-only";
import type { RawRow, WinWorkerSource } from "./types";

export function buildMssqlConfig(env: SyncWinworkerEnv): sql.config {
  const { WINWORKER_SQL_SERVER, WINWORKER_SQL_DATABASE, WINWORKER_SQL_USER, WINWORKER_SQL_PASSWORD } = env;
  if (!WINWORKER_SQL_SERVER || !WINWORKER_SQL_DATABASE || !WINWORKER_SQL_USER || !WINWORKER_SQL_PASSWORD) {
    throw new Error("WinWorker-Verbindung unvollständig konfiguriert.");
  }
  const instanceName = env.WINWORKER_SQL_INSTANCE;
  return {
    server: WINWORKER_SQL_SERVER,
    port: instanceName ? undefined : env.WINWORKER_SQL_PORT,
    database: WINWORKER_SQL_DATABASE,
    user: WINWORKER_SQL_USER,
    password: WINWORKER_SQL_PASSWORD,
    options: {
      instanceName,
      encrypt: true,
      trustServerCertificate: env.WINWORKER_SQL_TRUST_SERVER_CERT,
      // ApplicationIntent=ReadOnly: Signal an SQL Server, dass nur gelesen wird.
      readOnlyIntent: true,
      appName: "MalerHub-Sync",
    },
    // Ein Lauf liest nacheinander – eine Verbindung genügt und schont den Büro-Server.
    pool: { min: 0, max: 1 },
    connectionTimeout: 15_000,
    requestTimeout: 120_000,
  };
}

/**
 * SQL-Server-Meldungen können Datenwerte enthalten (z. B. „Conversion failed … value 'Kim Muster'“).
 * Deshalb nur Fehlerart und -nummer weitergeben, nie den Text.
 */
export function withoutData(e: unknown, context: string): Error {
  if (e instanceof sql.MSSQLError) {
    const number = (e as { number?: number }).number;
    // Anmeldung scheitert auch, wenn die Start-DB (WINWORKER_SQL_DATABASE) nicht existiert.
    const hint =
      e.code === "ELOGIN"
        ? " Benutzer/Passwort prüfen und ob WINWORKER_SQL_DATABASE auf dem Server existiert (Mandantenname)."
        : "";
    return new Error(
      `${context} (${e.name}${e.code ? ` ${e.code}` : ""}${number ? `, SQL-Fehler ${number}` : ""}).${hint}`,
    );
  }
  return e instanceof Error ? e : new Error(context);
}

/**
 * Alle Datenbanken, deren Rechte vor dem Lesen geprüft werden: die verbundene und jede, aus der die
 * Abfragen lesen (`WinWorker_<Modul>_<Mandant>`).
 */
export function databasesToCheck(env: SyncWinworkerEnv): string[] {
  const connected = env.WINWORKER_SQL_DATABASE;
  if (!connected) throw new Error("WinWorker-Verbindung unvollständig konfiguriert.");
  const tenant = winworkerTenantFromDatabase(connected);
  return [...new Set([connected, ...WINWORKER_MODULES.map((m) => winworkerDatabase(m, tenant))])];
}

/**
 * Benötigte DBs, die es auf dem Server nicht gibt (oder die der Login nicht sieht). Wichtig bei einem
 * weiteren WinWorker-Mandanten: Adressen und Stammdaten gibt es nur einmal (`_Standard`), siehe
 * docs/winworker-datenmodell.md. Wie der Sync dann liest, ist noch nicht geklärt; bis dahin Abbruch.
 */
export function missingDatabases(required: string[], existing: string[]): string[] {
  const present = new Set(existing.map((n) => n.toLowerCase()));
  return required.filter((n) => !present.has(n.toLowerCase()));
}

/**
 * Verbindet sich nur lesend mit WinWorker. Bricht ab, wenn die Abfragen noch Platzhalter enthalten,
 * eine benötigte DB fehlt oder der DB-Benutzer in einer der genutzten Datenbanken mehr als Leserechte hat.
 * Ohne `queries` werden die Abfragen für den WinWorker-Mandanten aus `WINWORKER_SQL_DATABASE` gebaut.
 */
export async function connectWinWorker(
  env: SyncWinworkerEnv,
  queries?: Record<ImportEntity, string>,
): Promise<WinWorkerSource> {
  const databases = databasesToCheck(env);
  const active =
    queries ?? buildWinworkerQueries(winworkerTenantFromDatabase(env.WINWORKER_SQL_DATABASE ?? ""));
  if (!queriesConfigured(active)) {
    throw new Error(
      "WinWorker-Abfragen sind noch nicht festgelegt (TODO_ in source/queries.ts). Bis dahin WINWORKER_SOURCE=mock.",
    );
  }
  for (const q of Object.values(active)) assertReadOnlyQuery(q);

  const pool = new sql.ConnectionPool(buildMssqlConfig(env));
  try {
    await pool.connect();
    const existing = await pool
      .request()
      .query<{ name: string }>("SELECT name FROM sys.databases WHERE HAS_DBACCESS(name) = 1");
    const missing = missingDatabases(
      databases,
      existing.recordset.map((r) => r.name),
    );
    if (missing.length > 0) {
      throw new Error(
        `WinWorker-Datenbanken fehlen oder sind für den Login nicht freigegeben: ${missing.join(", ")}.`,
      );
    }
    for (const database of databases) {
      const perms = await pool.request().query<{ permission_name: string }>(myPermissionsQuery(database));
      assertReadOnlyPermissions(perms.recordset.map((r) => r.permission_name));
      const objects = await pool.request().query<{ writable: number }>(writableObjectsQuery(database));
      assertNoWritableObjects(objects.recordset[0]?.writable ?? 0);
    }
  } catch (e) {
    await pool.close().catch(() => {});
    throw withoutData(e, "WinWorker-Verbindung oder Rechteprüfung fehlgeschlagen");
  }

  return {
    async read(entity) {
      try {
        // Abfragen sind oben vor dem Verbinden geprüft und danach unveränderlich.
        const result = await pool.request().query<RawRow>(active[entity]);
        return result.recordset;
      } catch (e) {
        throw withoutData(e, `WinWorker-Abfrage ${entity} fehlgeschlagen`);
      }
    },
    close: () => pool.close(),
  };
}
