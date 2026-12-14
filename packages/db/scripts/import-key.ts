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
import { generateImportKey } from "@malerhub/shared/import-key";
import { and, eq, isNull } from "drizzle-orm";
import { connectPostgres, requireOwnerUrl } from "../src/admin";
import { auditLog, importApiKeys, tenants } from "../src/schema";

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
    const { key, keyHash, keyPrefix } = generateImportKey();
    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(importApiKeys)
        .values({ tenantId: tenant.id, name, keyHash, keyPrefix })
        .returning({ id: importApiKeys.id });
      await tx.insert(auditLog).values({
        tenantId: tenant.id,
        actorUserId: null,
        action: "create",
        entityType: "import_api_key",
        entityId: created?.id ?? null,
        details: { by: "operator" },
      });
    });
    console.log(key);
  } else if (values.revoke) {
    const prefix = values.revoke;
    const revoked = await db.transaction(async (tx) => {
      const rows = await tx
        .update(importApiKeys)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(importApiKeys.tenantId, tenant.id),
            eq(importApiKeys.keyPrefix, prefix),
            isNull(importApiKeys.revokedAt),
          ),
        )
        .returning({ id: importApiKeys.id });
      for (const r of rows) {
        await tx.insert(auditLog).values({
          tenantId: tenant.id,
          actorUserId: null,
          action: "update",
          entityType: "import_api_key",
          entityId: r.id,
          details: { revoked: true, by: "operator" },
        });
      }
      return rows;
    });
    if (revoked.length === 0) fail("Kein gültiger Schlüssel mit diesem Präfix.");
    console.log(`${revoked.length} Schlüssel widerrufen.`);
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
