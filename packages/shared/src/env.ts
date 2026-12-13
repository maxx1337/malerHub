import { z } from "zod";

/**
 * Zentrale Prüfung der Umgebungsvariablen. Neue Variablen IMMER hier und in
 * `.env.example` ergänzen. Werte niemals loggen.
 */
export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Verbindung der App (Rolle app_user in Produktion). */
  DATABASE_URL: z.url(),
  /** Pool-Größe. PGlite (Dev/Test) erlaubt nur 1 Verbindung. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(1),
  /** Separate Owner-Verbindung nur für Migrationen/Seed. */
  MIGRATION_DATABASE_URL: z.url().optional(),
});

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
