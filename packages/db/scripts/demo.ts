/**
 * Demo-Daten in eine laufende Entwicklungs-DB laden (Owner-Verbindung, MIGRATION_DATABASE_URL).
 * Lädt zuerst den Seed (Voraussetzung), dann die Demo. Idempotent. Nie in Produktion.
 *
 *   pnpm db:demo   # bei laufendem `pnpm dev`; sonst MIGRATION_DATABASE_URL=… pnpm db:demo
 */
import { connectPostgres, requireOwnerUrl } from "../src/admin";
import { loadDemo } from "../src/demo";
import { seed } from "../src/seed";
import { localPhotoWriter } from "./demo-storage";

if (process.env.NODE_ENV === "production" || process.env.MALERHUB_ENVIRONMENT === "production") {
  console.error("Demo-Daten sind in Produktion verboten.");
  process.exit(1);
}
// Ohne Angabe: die lokale DB von `pnpm dev` (PGlite).
process.env.MIGRATION_DATABASE_URL ??= `postgres://postgres:postgres@127.0.0.1:${process.env.PGLITE_PORT ?? 54329}/postgres`;
const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });
try {
  await seed(db);
  const summary = await loadDemo(db, { putPhoto: localPhotoWriter() });
  console.log(
    `Demo-Daten geladen (neu: ${summary.users} Personen, ${summary.reports} Meldungen, ${summary.photos} Fotos).`,
  );
} finally {
  await close();
}
