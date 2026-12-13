import { z } from "zod";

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
  /** Öffentliche Adresse der App (Basis für Einladungslinks, Passkey-Domain, Cookies). */
  APP_URL: z.url().default("http://localhost:3000"),
  /** Signiert Sitzungs-Cookies. Mindestens 32 Zeichen, z. B. `openssl rand -base64 32`. */
  BETTER_AUTH_SECRET: z.string().min(32).optional(),
});

export const serverEnvSchema = baseSchema
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && !env.BETTER_AUTH_SECRET) {
      ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_SECRET"], message: "in Produktion Pflicht" });
    }
  })
  .transform((env) => ({ ...env, BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET }));

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    // Nur Variablennamen ausgeben, niemals Werte (könnten Secrets enthalten).
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Ungültige oder fehlende Umgebungsvariablen: ${names}`);
  }
  return result.data;
}
