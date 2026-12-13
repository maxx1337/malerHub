import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { type AppDatabase, toAppDatabase } from "./tenant";
import type { AnyDatabase } from "./types";

export interface ConnectOptions {
  /** Pool-Größe. In Dev/Test (PGlite) zwingend 1. */
  max?: number;
}

/** Interne Verbindung. Nur für admin.ts und createAppDatabase. */
export function connectPostgres(url: string, opts: ConnectOptions = {}) {
  const client = postgres(url, { max: opts.max ?? 10, onnotice: () => {} });
  const db = drizzle(client, { schema, casing: "snake_case" }) as unknown as AnyDatabase;
  return { db, close: () => client.end() };
}

/**
 * Datenbank für die App. Liefert nur `withTenant` – jeder Zugriff läuft
 * damit automatisch unter RLS mit gesetztem Mandanten.
 */
export function createAppDatabase(url: string, opts: ConnectOptions = {}): AppDatabase {
  const { db, close } = connectPostgres(url, opts);
  return toAppDatabase(db, close);
}
