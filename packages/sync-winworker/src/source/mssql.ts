import type { SyncWinworkerEnv } from "@malerhub/shared/env";
import type { ImportEntity } from "@malerhub/shared/winworker-import";
import sql from "mssql";
import { queriesConfigured, WINWORKER_QUERIES } from "./queries";
import { assertReadOnlyPermissions, assertReadOnlyQuery, MY_PERMISSIONS_QUERY } from "./read-only";
import type { RawRow, WinWorkerSource } from "./types";

export function buildMssqlConfig(env: SyncWinworkerEnv): sql.config {
  const { WINWORKER_SQL_SERVER, WINWORKER_SQL_DATABASE, WINWORKER_SQL_USER, WINWORKER_SQL_PASSWORD } = env;
  if (!WINWORKER_SQL_SERVER || !WINWORKER_SQL_DATABASE || !WINWORKER_SQL_USER || !WINWORKER_SQL_PASSWORD) {
    throw new Error("WinWorker-Verbindung unvollständig konfiguriert.");
  }
  return {
    server: WINWORKER_SQL_SERVER,
    ...(env.WINWORKER_SQL_INSTANCE ? {} : { port: env.WINWORKER_SQL_PORT }),
    database: WINWORKER_SQL_DATABASE,
    user: WINWORKER_SQL_USER,
    password: WINWORKER_SQL_PASSWORD,
    options: {
      ...(env.WINWORKER_SQL_INSTANCE ? { instanceName: env.WINWORKER_SQL_INSTANCE } : {}),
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
 * Verbindet sich nur lesend mit WinWorker. Bricht ab, wenn die Abfragen noch Platzhalter enthalten
 * oder der DB-Benutzer mehr als Leserechte hat.
 */
export async function connectWinWorker(
  env: SyncWinworkerEnv,
  queries: Record<ImportEntity, string> = WINWORKER_QUERIES,
): Promise<WinWorkerSource> {
  if (!queriesConfigured(queries)) {
    throw new Error(
      "WinWorker-Abfragen sind noch nicht festgelegt (TODO_ in source/queries.ts). Bis dahin WINWORKER_SOURCE=mock.",
    );
  }
  for (const q of Object.values(queries)) assertReadOnlyQuery(q);

  const pool = new sql.ConnectionPool(buildMssqlConfig(env));
  await pool.connect();
  try {
    const perms = await pool.request().query<{ permission_name: string }>(MY_PERMISSIONS_QUERY);
    assertReadOnlyPermissions(perms.recordset.map((r) => r.permission_name));
  } catch (e) {
    await pool.close();
    throw e;
  }

  return {
    async read(entity) {
      const query = queries[entity];
      assertReadOnlyQuery(query);
      const result = await pool.request().query<RawRow>(query);
      return result.recordset;
    },
    close: () => pool.close(),
  };
}
