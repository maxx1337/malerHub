import { migratePostgresUrl, requireOwnerUrl } from "../src/admin";

await migratePostgresUrl(requireOwnerUrl());
console.log("Migrationen angewendet.");
