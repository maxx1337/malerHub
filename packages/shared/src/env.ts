import { z } from "zod";

/**
 * Zentrale Prüfung der Umgebungsvariablen. Neue Variablen IMMER hier und in
 * `.env.example` ergänzen. Werte niemals loggen.
 */
export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /**
   * Verbindung der App. In Produktion eine Login-Rolle (z. B. `app_login`), die
   * Mitglied von `app_user` ist – `app_user` selbst ist NOLOGIN.
   */
  DATABASE_URL: z.url(),
  /** Pool-Größe. PGlite erlaubt nur 1 Verbindung – das setzen `pnpm dev` und E2E selbst. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** HTTPS Pflicht; HTTP nur für lokale Tests (localhost/127.0.0.1). */
const isLocalUrl = (value: string) =>
  URL.canParse(value) && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(value).hostname);
const importUrl = z
  .url()
  .refine(
    (value) => isLocalUrl(value) || (URL.canParse(value) && new URL(value).protocol === "https:"),
    "Nur HTTPS erlaubt (HTTP nur für localhost)",
  );

/** Leere Werte (`X=` in .env) gelten als nicht gesetzt. */
const unset = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === "" ? undefined : v), schema);

/**
 * Sync-Dienst im Büro (`packages/sync-winworker`). Läuft getrennt von der App.
 * Zugangsdaten zur WinWorker-DB: nur ein Benutzer mit Leserechten (siehe Paket-README).
 */
export const syncWinworkerEnvSchema = z
  .object({
    /** `mock` = erfundene Testdaten (Standard), `mssql` = echte WinWorker-DB (nur lesend). */
    WINWORKER_SOURCE: unset(z.enum(["mock", "mssql"]).default("mock")),
    WINWORKER_SQL_SERVER: unset(z.string().min(1).optional()),
    /** Benannte Instanz (z. B. `WINWORKER`). Ist sie gesetzt, wird der Port über den SQL Browser ermittelt. */
    WINWORKER_SQL_INSTANCE: unset(z.string().min(1).optional()),
    WINWORKER_SQL_PORT: unset(z.coerce.number().int().min(1).max(65535).default(1433)),
    WINWORKER_SQL_DATABASE: unset(z.string().min(1).optional()),
    WINWORKER_SQL_USER: unset(z.string().min(1).optional()),
    WINWORKER_SQL_PASSWORD: unset(z.string().min(1).optional()),
    /** Nur setzen, wenn der SQL Server ein selbstsigniertes Zertifikat hat (im Büro-LAN üblich). */
    WINWORKER_SQL_TRUST_SERVER_CERT: unset(z.stringbool().default(false)),
    MALERHUB_IMPORT_URL: unset(importUrl.optional()),
    /** API-Key des Mandanten (wird in der App erzeugt). Niemals loggen. */
    MALERHUB_IMPORT_API_KEY: unset(z.string().min(32).optional()),
    SYNC_INTERVAL_MINUTES: unset(z.coerce.number().int().min(5).max(1440).default(30)),
  })
  .superRefine((env, ctx) => {
    if (env.WINWORKER_SOURCE === "mock") {
      // Mock-Daten an eine echte App würden dort als vollständiger Schnappschuss alle echten Daten deaktivieren.
      if (env.MALERHUB_IMPORT_URL && !isLocalUrl(env.MALERHUB_IMPORT_URL)) {
        ctx.addIssue({
          code: "custom",
          path: ["WINWORKER_SOURCE"],
          message: "Mock-Daten nur an localhost senden",
        });
      }
      return;
    }
    for (const key of [
      "WINWORKER_SQL_SERVER",
      "WINWORKER_SQL_DATABASE",
      "WINWORKER_SQL_USER",
      "WINWORKER_SQL_PASSWORD",
    ] as const) {
      if (!env[key])
        ctx.addIssue({ code: "custom", path: [key], message: "Pflicht bei WINWORKER_SOURCE=mssql" });
    }
  });

export type SyncWinworkerEnv = z.infer<typeof syncWinworkerEnvSchema>;

function parseEnv<S extends z.ZodType>(schema: S, source: Record<string, string | undefined>): z.infer<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Nur Variablennamen ausgeben, niemals Werte (könnten Secrets enthalten).
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Ungültige oder fehlende Umgebungsvariablen: ${names}`);
  }
  return result.data;
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  return parseEnv(serverEnvSchema, source);
}

export function parseSyncWinworkerEnv(source: Record<string, string | undefined>): SyncWinworkerEnv {
  return parseEnv(syncWinworkerEnvSchema, source);
}
