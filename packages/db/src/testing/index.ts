/**
 * Test-Helfer: frische Datenbank pro Testdatei mit echten Migrationen + Seed.
 *
 * Standard: PGlite im Speicher.
 * Mit TEST_DATABASE_URL (echtes Postgres, z. B. CI-Service): pro Aufruf eine
 * eigene Datenbank anlegen, migrieren, seeden und am Ende wieder löschen.
 * Die App-Sicht verbindet sich dort wie in Produktion über eine Login-Rolle
 * ohne Superuser-Rechte (`app_login`, Mitglied von `app_user`, `auth_service`, `import_service`,
 * `job_service`, `job_queue`, `operator_service`).
 */
import { randomBytes } from "node:crypto";
import type { SQL } from "drizzle-orm";
import postgres from "postgres";
import { connectPostgres, migratePgliteDb, migratePostgresUrl, openPglite } from "../admin";
import { type AuthDatabase, toAuthDatabase } from "../auth-db";
import { type ImportDatabase, toImportDatabase } from "../import-db";
import { type JobsDatabase, toJobsDatabase } from "../jobs-db";
import { type OperatorDatabase, toOperatorDatabase } from "../operator-db";
import { pushQuietHours } from "../schema";
import { SEED, seed } from "../seed";
import { type AppDatabase, toAppDatabase } from "../tenant";
import type { AnyDatabase } from "../types";

export { SEED, type SeedUserKey, seedContext } from "../seed";

/** Nur für Tests: Login-Rolle, wie sie der Betrieb in Produktion anlegt. */
const TEST_LOGIN_ROLE = "app_login";
const TEST_LOGIN_PASSWORD = "app_login_test";

export interface TestDatabase {
  /** Owner-Zugriff ohne RLS-Kontext (nur für Arrange/Assert in Tests). */
  owner: AnyDatabase;
  /** App-Zugriff, nur über withTenant. */
  app: AppDatabase;
  /** Anmeldeschicht (Rolle auth_service, ohne Mandanten-Kontext). */
  auth: AuthDatabase;
  /** Import-API (Rolle import_service, Mandant aus dem API-Schlüssel). */
  import: ImportDatabase;
  /** Hintergrund-Jobs (Rolle job_service, Mandant je Aufruf). */
  jobs: JobsDatabase;
  /** Betreiber-Oberfläche (Rolle operator_service). */
  operator: OperatorDatabase;
  close(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const baseUrl = process.env.TEST_DATABASE_URL;

  if (!baseUrl) {
    const { db, close } = await openPglite();
    await migratePgliteDb(db);
    await seed(db);
    return {
      owner: db,
      app: toAppDatabase(db, async () => {}),
      auth: toAuthDatabase(db),
      import: toImportDatabase(db),
      jobs: toJobsDatabase(db),
      operator: toOperatorDatabase(db),
      close,
    };
  }

  const dbName = `malerhub_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(baseUrl, { max: 1, onnotice: () => {} });
  let owner: ReturnType<typeof connectPostgres> | undefined;
  let app: ReturnType<typeof connectPostgres> | undefined;
  const cleanup = async () => {
    await app?.close().catch(() => {});
    await owner?.close().catch(() => {});
    await admin.unsafe(`drop database if exists ${dbName} with (force)`);
    await admin.end();
  };

  try {
    await admin.unsafe(`create database ${dbName}`);
    const ownerUrl = new URL(baseUrl);
    ownerUrl.pathname = `/${dbName}`;
    await migratePostgresUrl(ownerUrl.toString());

    owner = connectPostgres(ownerUrl.toString(), { max: 1 });
    await seed(owner.db);

    await ensureLoginRole(admin);
    const appUrl = new URL(ownerUrl);
    appUrl.username = TEST_LOGIN_ROLE;
    appUrl.password = TEST_LOGIN_PASSWORD;
    app = connectPostgres(appUrl.toString(), { max: 1 });

    return {
      owner: owner.db,
      app: toAppDatabase(app.db, async () => {}),
      auth: toAuthDatabase(app.db),
      import: toImportDatabase(app.db),
      jobs: toJobsDatabase(app.db),
      operator: toOperatorDatabase(app.db),
      close: cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

async function ensureLoginRole(admin: postgres.Sql): Promise<void> {
  await admin.unsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${TEST_LOGIN_ROLE}') THEN
        CREATE ROLE ${TEST_LOGIN_ROLE} LOGIN PASSWORD '${TEST_LOGIN_PASSWORD}'
          NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
      END IF;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL;
    END
    $$;
  `);
  await admin.unsafe(
    `GRANT app_user, auth_service, import_service, job_service, job_queue, operator_service TO ${TEST_LOGIN_ROLE}`,
  );
}

/** Rohes SQL ausführen und Zeilen treiberunabhängig zurückgeben (PGlite vs. postgres-js). */
export async function queryRows<T>(db: AnyDatabase, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

/**
 * Erwartet einen Datenbankfehler. Drizzle verpackt Postgres-Fehler (DrizzleQueryError.cause),
 * daher werden Meldung und Ursache gemeinsam geprüft.
 */
export async function expectDbError(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (err === null) throw new Error("Erwartet: Datenbankfehler, aber die Abfrage war erfolgreich");
  const msg = `${String((err as Error).message)} ${String((err as { cause?: Error }).cause?.message ?? "")}`;
  if (!pattern.test(msg)) throw new Error(`Datenbankfehler passt nicht zu ${pattern}: ${msg}`);
}

/**
 * Ruhezeiten für alle Seed-Personen ausschalten (Standard ist an, ADR 0029): Push-Tests sollen nicht
 * von der Uhrzeit des Testlaufs abhängen. Ruhezeiten selbst haben eigene Tests mit fester Zeit.
 */
export async function disableQuietHours(t: Pick<TestDatabase, "owner">): Promise<void> {
  await t.owner
    .insert(pushQuietHours)
    .values(
      Object.values(SEED.users).map((u) => ({
        tenantId: SEED.tenants[u.tenant].id,
        userId: u.id,
        enabled: false,
      })),
    )
    .onConflictDoUpdate({ target: pushQuietHours.userId, set: { enabled: false } });
}
