import { connectPostgres } from "../src/admin";
import { seed } from "../src/seed";

if (process.env.NODE_ENV === "production") {
  console.error("Seed ist in Produktion verboten.");
  process.exit(1);
}
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("MIGRATION_DATABASE_URL oder DATABASE_URL fehlt.");
  process.exit(1);
}
const { db, close } = connectPostgres(url, { max: 1 });
await seed(db);
await close();
console.log("Testdaten geladen.");
