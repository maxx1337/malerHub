import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

export type Schema = typeof schema;

/** Beliebige Drizzle-Postgres-Datenbank (postgres-js oder PGlite). Nur intern verwenden. */
export type AnyDatabase = PgDatabase<PgQueryResultHKT, Schema>;

/** Transaktion mit gesetztem Mandanten-Kontext. Einzige DB-Schnittstelle für App-Code. */
export type TenantTx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;
