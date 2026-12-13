import { migratePostgresUrl } from "../src/admin";

const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("MIGRATION_DATABASE_URL oder DATABASE_URL fehlt.");
  process.exit(1);
}
await migratePostgresUrl(url);
console.log("Migrationen angewendet.");
