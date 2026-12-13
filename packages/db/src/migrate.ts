import { fileURLToPath } from "node:url";

/** Absoluter Pfad zum Migrationsordner. */
export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));
