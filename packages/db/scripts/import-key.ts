/**
 * Betreiber-Werkzeug: API-Schlüssel für den WinWorker-Sync eines Betriebs verwalten.
 * Läuft mit der Owner-Verbindung (MIGRATION_DATABASE_URL).
 *
 *   pnpm db:import-key --tenant muster-maler --create "Büro-Server"   # gibt den Schlüssel EINMAL aus
 *   pnpm db:import-key --tenant muster-maler --list
 *   pnpm db:import-key --tenant muster-maler --revoke mh_imp_AbCdEf
 *
 * Gespeichert wird nur der Hash. Den Schlüssel direkt in die .env des Sync-Dienstes eintragen.
 */
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { connectPostgres, requireOwnerUrl } from "../src/admin";
import { createImportKey, revokeImportKeys } from "../src/import-keys";
import { importApiKeys, tenants } from "../src/schema";

const { values } = parseArgs({
  options: {
    tenant: { type: "string" },
    create: { type: "string" },
    list: { type: "boolean" },
    revoke: { type: "string" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!values.tenant) fail("--tenant <slug> angeben.");
const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });

try {
  const [tenant] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, values.tenant));
  if (!tenant) fail("Betrieb nicht gefunden.");

  const name = values.create;
  if (name) {
    console.log(await createImportKey(db, tenant.id, name));
  } else if (values.revoke) {
    const revoked = await revokeImportKeys(db, tenant.id, { keyPrefix: values.revoke });
    if (revoked === 0) fail("Kein gültiger Schlüssel mit diesem Präfix.");
    console.log(`${revoked} Schlüssel widerrufen.`);
  } else if (values.list) {
    const keys = await db
      .select({
        prefix: importApiKeys.keyPrefix,
        name: importApiKeys.name,
        createdAt: importApiKeys.createdAt,
        revokedAt: importApiKeys.revokedAt,
      })
      .from(importApiKeys)
      .where(eq(importApiKeys.tenantId, tenant.id));
    console.table(keys);
  } else {
    fail("--create <name>, --list oder --revoke <präfix> angeben.");
  }
} finally {
  await close();
}
