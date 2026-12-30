import { z } from "zod";
import { IMPORT_KEY_RE } from "./import-key";

/**
 * Zentrale Prüfung der Umgebungsvariablen. Neue Variablen IMMER hier und in
 * `.env.example` ergänzen. Werte niemals loggen.
 */
/** Nur für Entwicklung/Tests. In Produktion ist BETTER_AUTH_SECRET Pflicht. */
const DEV_AUTH_SECRET = "dev-secret-nicht-fuer-produktion-0123456789";

const baseSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /**
   * Verbindung der App. In Produktion eine Login-Rolle (z. B. `app_login`), die
   * Mitglied von `app_user` ist – `app_user` selbst ist NOLOGIN.
   */
  DATABASE_URL: z.url(),
  /** Pool-Größe. PGlite erlaubt nur 1 Verbindung – das setzen `pnpm dev` und E2E selbst. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  /** Commit des gebauten Images, setzt server/Dockerfile. `/api/health` nennt ihn, leer = unbekannt. */
  APP_VERSION: z.string().optional(),
  /** Name der Instanz (Compose-Projekt). `/api/health` nennt ihn, leer = unbekannt. */
  APP_INSTANCE: z.string().optional(),
  /** Öffentliche Adresse der App (Basis für Einladungslinks, Passkey-Domain, Cookies). */
  APP_URL: z.url().optional(),
  /**
   * Adresse der Provider-Oberfläche (ADR 0021), z. B. `https://provider.example.de`. Eigener Host,
   * nicht der von APP_URL. Ohne Wert ist die Provider-Oberfläche abgeschaltet.
   */
  OPERATOR_URL: z.url().optional(),
  /** Signiert Sitzungs-Cookies. Mindestens 32 Zeichen, z. B. `openssl rand -base64 32`. */
  BETTER_AUTH_SECRET: z.string().min(32).optional(),
  /**
   * Web Push (VAPID). Optional: ohne Schlüssel bleibt Push aus. Erzeugen mit
   * `pnpm --filter @malerhub/web exec web-push generate-vapid-keys`. Privaten Schlüssel nie loggen.
   */
  VAPID_PUBLIC_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{87}$/)
    .optional(),
  VAPID_PRIVATE_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .optional(),
  /** Kontakt für die Push-Dienste: `mailto:` oder `https:`-Adresse des Providers (nicht des Kunden). */
  VAPID_SUBJECT: z
    .string()
    .regex(/^(mailto:|https:\/\/)\S+$/)
    .optional(),
  /**
   * Schlüssel für Führerscheinfotos und verschlüsselte Felder (z. B. Entra-Client-Secrets), 32 Byte
   * Base64: `openssl rand -base64 32`. Ohne ihn werden keine Führerscheinfotos gespeichert und die
   * Microsoft-Anmeldung ist abgeschaltet. Auf Servern Pflicht (server/compose.yaml).
   */
  DATA_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "32 Byte Base64")
    .optional(),
  /**
   * Fotos: `local` = Dateisystem (Standard; in Produktion nur mit dauerhaftem Volume),
   * `s3` = S3-kompatibel (privater Bucket).
   */
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  /** Ordner für `local` (relativ zum Arbeitsverzeichnis der App). */
  STORAGE_LOCAL_DIR: z.string().min(1).default(".storage"),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1).default("eu-central"),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  /**
   * Spracheingabe bei Meldungen (ADR 0042). Ohne Schlüssel ist sie aus. Schlüssel nie loggen.
   * Standard: IONOS AI Model Hub (Deutschland), OpenAI-kompatible Schnittstelle.
   */
  TRANSCRIPTION_API_KEY: z.string().min(1).optional(),
  TRANSCRIPTION_URL: z
    .url()
    .refine((value) => isHttpsOrLocal(value), "Nur HTTPS erlaubt (HTTP nur für localhost)")
    .default("https://openai.inference.de-txl.ionos.com/v1/audio/transcriptions"),
  TRANSCRIPTION_MODEL: z.string().min(1).default("openai/whisper-large-v3"),
  /**
   * E-Mail: `log` schreibt nur Betreff + Empfängerzahl ins Log (Standard, kein Versand),
   * `smtp` versendet über den Standard-SMTP-Server des Providers (ADR 0020).
   */
  MAIL_TRANSPORT: z.enum(["log", "smtp"]).default("log"),
  SMTP_HOST: z.string().min(1).optional(),
  /** 587 = STARTTLS (Standard; viele Hoster sperren 25 und 465 ausgehend), 465 = TLS. */
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().min(1).optional(),
  /** Niemals loggen. */
  SMTP_PASSWORD: z.string().min(1).optional(),
  /** Absender, z. B. `MalerHub <noreply@example.de>` (Domain mit SPF/DKIM beim SMTP-Anbieter). */
  MAIL_FROM: z.string().min(3).optional(),
  /**
   * Hintergrund-Jobs (pg-boss: Erinnerungen, Fotolöschung, Aufräumen) in diesem Prozess starten.
   * Standard: in Produktion an, sonst aus.
   */
  JOBS_ENABLED: z.stringbool().optional(),
  /**
   * Job-Pings (docs/operations.md): Push-URL je Job, nach jedem erfolgreichen Lauf aufgerufen (GET),
   * z. B. Uptime-Kuma-Push oder Healthchecks. Format `queue-name=https://…`, mehrere durch Komma oder
   * Leerzeichen getrennt. Ohne Wert: keine Pings. URLs enthalten Tokens: niemals loggen.
   */
  JOB_PING_URLS: z
    .string()
    .transform((value, ctx) => {
      const urls: Record<string, string> = {};
      for (const entry of value.split(/[\s,]+/).filter(Boolean)) {
        const at = entry.indexOf("=");
        const name = entry.slice(0, at);
        const url = entry.slice(at + 1);
        if (at < 1 || !/^[a-z0-9-]+$/.test(name) || !isHttpsOrLocal(url) || name in urls) {
          ctx.addIssue({ code: "custom", message: "Format: queue-name=https://…" });
          return z.NEVER;
        }
        urls[name] = url;
      }
      return urls;
    })
    .optional(),
  /**
   * Alarm bei fehlgeschlagenen Jobs (POST, Klartext ohne Personendaten), z. B. ntfy-Topic. Das Backup
   * meldet sich getrennt davon (BACKUP_PING_URL in server/.env.example).
   */
  ALERT_WEBHOOK_URL: z.url().optional(),
});

export const serverEnvSchema = baseSchema
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && !env.BETTER_AUTH_SECRET) {
      ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_SECRET"], message: "in Produktion Pflicht" });
    }
    const vapid = [env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT];
    if (vapid.some(Boolean) && !vapid.every(Boolean)) {
      ctx.addIssue({ code: "custom", path: ["VAPID_PUBLIC_KEY"], message: "VAPID-Werte nur vollständig" });
    }
    if (env.STORAGE_DRIVER === "s3") {
      for (const key of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const) {
        if (!env[key])
          ctx.addIssue({ code: "custom", path: [key], message: "Pflicht bei STORAGE_DRIVER=s3" });
      }
    }
    if (env.MAIL_TRANSPORT === "smtp") {
      for (const key of ["SMTP_HOST", "MAIL_FROM"] as const) {
        if (!env[key])
          ctx.addIssue({ code: "custom", path: [key], message: "Pflicht bei MAIL_TRANSPORT=smtp" });
      }
      if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
        ctx.addIssue({
          code: "custom",
          path: ["SMTP_USER"],
          message: "SMTP_USER und SMTP_PASSWORD nur zusammen",
        });
      }
    }
    // Passkey-Domain, Cookies und Einladungslinks hängen daran: in Produktion ausdrücklich und HTTPS.
    if (env.NODE_ENV === "production") {
      if (!env.APP_URL) {
        ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "in Produktion Pflicht" });
      } else if (!isLocalUrl(env.APP_URL) && URL.parse(env.APP_URL)?.protocol !== "https:") {
        ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "in Produktion nur https" });
      }
    }
    if (env.OPERATOR_URL) {
      const operator = URL.parse(env.OPERATOR_URL);
      const app = URL.parse(env.APP_URL ?? "http://localhost:3000");
      if (operator?.host === app?.host) {
        ctx.addIssue({
          code: "custom",
          path: ["OPERATOR_URL"],
          message: "eigener Host, nicht der von APP_URL",
        });
      }
      if (env.NODE_ENV === "production" && !isLocalUrl(env.OPERATOR_URL) && operator?.protocol !== "https:") {
        ctx.addIssue({ code: "custom", path: ["OPERATOR_URL"], message: "in Produktion nur https" });
      }
    }
  })
  .transform((env) => ({
    ...env,
    APP_URL: env.APP_URL ?? "http://localhost:3000",
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET,
    JOBS_ENABLED: env.JOBS_ENABLED ?? env.NODE_ENV === "production",
  }));

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** HTTPS Pflicht; HTTP nur für lokale Tests (localhost, *.localhost, 127.0.0.1). */
const isLocalUrl = (value: string) => {
  const host = URL.parse(value)?.hostname ?? "";
  return ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".localhost");
};
const isHttpsOrLocal = (value: string) => {
  const url = URL.parse(value);
  return url !== null && (url.protocol === "https:" || (url.protocol === "http:" && isLocalUrl(value)));
};
// Zod 4 führt refine auch nach gescheitertem z.url() aus – daher URL.parse (wirft nicht).
const importUrl = z
  .url()
  .refine(
    (value) => isLocalUrl(value) || URL.parse(value)?.protocol === "https:",
    "Nur HTTPS erlaubt (HTTP nur für localhost)",
  );

/**
 * Sync-Dienst im Büro (`packages/sync-winworker`). Läuft getrennt von der App.
 * Zugangsdaten zur WinWorker-DB: nur ein Benutzer mit Leserechten (siehe Paket-README).
 */
export const syncWinworkerEnvSchema = z
  .object({
    /** `mock` = erfundene Testdaten (Standard), `mssql` = echte WinWorker-DB (nur lesend). */
    WINWORKER_SOURCE: z.enum(["mock", "mssql"]).default("mock"),
    WINWORKER_SQL_SERVER: z.string().min(1).optional(),
    /** Benannte Instanz (z. B. `WINWORKER`). Ist sie gesetzt, wird der Port über den SQL Browser ermittelt. */
    WINWORKER_SQL_INSTANCE: z.string().min(1).optional(),
    WINWORKER_SQL_PORT: z.coerce.number().int().min(1).max(65535).default(1433),
    WINWORKER_SQL_DATABASE: z.string().min(1).optional(),
    WINWORKER_SQL_USER: z.string().min(1).optional(),
    WINWORKER_SQL_PASSWORD: z.string().min(1).optional(),
    /** Nur setzen, wenn der SQL Server ein selbstsigniertes Zertifikat hat (im Büro-LAN üblich). */
    WINWORKER_SQL_TRUST_SERVER_CERT: z.stringbool().default(false),
    MALERHUB_IMPORT_URL: importUrl.optional(),
    /** API-Key des Mandanten (wird in der App erzeugt). Niemals loggen. */
    MALERHUB_IMPORT_API_KEY: z.string().regex(IMPORT_KEY_RE).optional(),
    SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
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
  // Leere Werte (`X=` in .env) gelten als nicht gesetzt.
  const result = schema.safeParse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== "")));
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
