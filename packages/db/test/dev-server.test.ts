/**
 * Lokaler DB-Server (scripts/dev-server.ts): PGlite hinter `pglite-socket` mit mehreren Verbindungen
 * (App-Pools, `pnpm auth:invite`, E2E-Hilfsskripte). PGlite hat nur eine Sitzung: Abfragen im
 * erweiterten Protokoll (Parse/Bind/Execute bis Sync) dürfen sich nicht mit denen anderer
 * Verbindungen mischen, sonst bindet eine Verbindung die Abfrage der anderen
 * ("bind message supplies 1 parameters …", "unnamed prepared statement does not exist").
 */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serializeExtendedProtocol } from "../scripts/socket-db";

describe("dev-server: mehrere Verbindungen", () => {
  let pg: PGlite;
  let server: PGLiteSocketServer;
  let url: string;

  beforeAll(async () => {
    pg = new PGlite();
    await pg.waitReady;
    server = new PGLiteSocketServer({
      db: serializeExtendedProtocol(pg),
      port: 0,
      host: "127.0.0.1",
      maxConnections: 4,
    });
    await server.start();
    url = `postgres://postgres:postgres@${server.getServerConn()}/postgres`;
  });

  afterAll(async () => {
    await server.stop();
    await pg.close();
  });

  it("mischt gleichzeitige Abfragen mehrerer Verbindungen nicht", async () => {
    // prepare: false: unbenannte Abfragen wie bei node-postgres (pg-boss) und Skripten.
    const clients = Array.from({ length: 3 }, () =>
      postgres(url, { max: 1, prepare: false, onnotice: () => {} }),
    );
    const count = 300;
    try {
      const runs = Array.from({ length: count }, (_, i) => {
        const sql = clients[i % clients.length] as postgres.Sql;
        // Unterschiedliche Parameterzahl je Verbindung: ein fremdes Bind fällt sofort auf.
        const query =
          i % 3 === 0
            ? sql`select ${i}::int as v`
            : i % 3 === 1
              ? sql`select ${i}::int + ${1}::int - ${1}::int as v`
              : sql`select ${i}::int + ${1}::int + ${2}::int - ${3}::int as v`;
        return query.then((rows) => rows[0]?.v);
      });
      const results = await Promise.allSettled(runs);
      expect(results.map((r) => (r.status === "fulfilled" ? r.value : String(r.reason)))).toEqual(
        Array.from({ length: count }, (_, i) => i),
      );
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
  });

  it("Transaktionen bleiben bei ihrer Verbindung", async () => {
    const a = postgres(url, { max: 1, onnotice: () => {} });
    const b = postgres(url, { max: 1, onnotice: () => {} });
    try {
      await a`create table if not exists t_tx (v int)`;
      const tx = a.begin(async (sql) => {
        await sql`insert into t_tx values (${1})`;
        await new Promise((r) => setTimeout(r, 50));
        await sql`insert into t_tx values (${2})`;
      });
      const other = b`select ${7}::int as v`.then((rows) => rows[0]?.v);
      await tx;
      expect(await other).toBe(7);
      expect((await b`select count(*)::int as n from t_tx`)[0]?.n).toBe(2);
    } finally {
      await Promise.all([a.end(), b.end()]);
    }
  });
});
