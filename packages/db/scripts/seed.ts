import { connectPostgres, requireOwnerUrl } from "../src/admin";
import { seed } from "../src/seed";

if (process.env.NODE_ENV === "production") {
  console.error("Seed ist in Produktion verboten.");
  process.exit(1);
}
const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });
await seed(db);
await close();
console.log("Testdaten geladen.");
