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
  /** Pool-Größe. Standard: 10 in Produktion, sonst 1 (PGlite erlaubt nur 1 Verbindung). */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).optional(),
  /** Separate Owner-Verbindung nur für Migrationen/Seed. */
  MIGRATION_DATABASE_URL: z.url().optional(),
});

export type ServerEnv = Omit<z.infer<typeof serverEnvSchema>, "DATABASE_POOL_MAX"> & {
  DATABASE_POOL_MAX: number;
};

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    // Nur Variablennamen ausgeben, niemals Werte (könnten Secrets enthalten).
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Ungültige oder fehlende Umgebungsvariablen: ${names}`);
  }
  const data = result.data;
  return {
    ...data,
    DATABASE_POOL_MAX: data.DATABASE_POOL_MAX ?? (data.NODE_ENV === "production" ? 10 : 1),
  };
}
