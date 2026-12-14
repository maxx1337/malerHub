/**
 * Betreiber-Werkzeug: Microsoft-Entra-Anmeldung für einen Betrieb einrichten,
 * ändern oder abschalten. Läuft mit der Owner-Verbindung (MIGRATION_DATABASE_URL).
 *
 *   ENTRA_CLIENT_SECRET=… pnpm auth:entra --tenant muster-maler --directory-id <uuid> --client-id <id>
 *   pnpm auth:entra --tenant muster-maler --disable
 *
 * Das Secret kommt nur aus der Umgebung (nicht als Argument: Shell-Verlauf) und
 * wird mit DATA_ENCRYPTION_KEY verschlüsselt gespeichert.
 */
import { parseArgs } from "node:util";
import { auditLog, entraConfigs, tenants } from "@malerhub/db";
import { connectPostgres, requireOwnerUrl } from "@malerhub/db/admin";
import { eq } from "drizzle-orm";
import * as z from "zod";
import { encryptSecret, parseEncryptionKey } from "../src/secret-box";

const { values } = parseArgs({
  options: {
    tenant: { type: "string" },
    "directory-id": { type: "string" },
    "client-id": { type: "string" },
    disable: { type: "boolean", default: false },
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

  if (values.disable) {
    const changed = await db.transaction(async (tx) => {
      const rows = await tx
        .update(entraConfigs)
        .set({ enabled: false, updatedAt: new Date() })
        .where(eq(entraConfigs.tenantId, tenant.id))
        .returning({ id: entraConfigs.tenantId });
      if (rows.length === 0) return false;
      await tx.insert(auditLog).values({
        tenantId: tenant.id,
        action: "update",
        entityType: "entra_config",
        entityId: tenant.id,
        details: { enabled: false, by: "operator" },
      });
      return true;
    });
    if (!changed) fail("Für diesen Betrieb ist keine Microsoft-Anmeldung eingerichtet.");
    console.log("Microsoft-Anmeldung abgeschaltet.");
  } else {
    const directoryId = z.uuid().safeParse(values["directory-id"]);
    if (!directoryId.success) fail("--directory-id <Verzeichnis-ID (UUID)> angeben.");
    const clientId = values["client-id"]?.trim();
    if (!clientId) fail("--client-id <Anwendungs-ID> angeben.");
    const secret = process.env.ENTRA_CLIENT_SECRET?.trim();
    if (!secret) fail("ENTRA_CLIENT_SECRET in der Umgebung setzen.");
    const keyB64 = process.env.DATA_ENCRYPTION_KEY;
    if (!keyB64) fail("DATA_ENCRYPTION_KEY fehlt (derselbe Schlüssel wie in der App).");
    const clientSecretEnc = encryptSecret(secret, parseEncryptionKey(keyB64), tenant.id);
    const row = {
      directoryId: directoryId.data,
      clientId,
      clientSecretEnc,
      enabled: true,
      updatedAt: new Date(),
    };
    await db.transaction(async (tx) => {
      await tx
        .insert(entraConfigs)
        .values({ tenantId: tenant.id, ...row })
        .onConflictDoUpdate({ target: entraConfigs.tenantId, set: row });
      await tx.insert(auditLog).values({
        tenantId: tenant.id,
        action: "update",
        entityType: "entra_config",
        entityId: tenant.id,
        details: { enabled: true, by: "operator" },
      });
    });
    const appUrl = process.env.APP_URL ?? "http://localhost:3000";
    if (!process.env.APP_URL)
      console.log("Hinweis: APP_URL nicht gesetzt – Adressen unten gelten nur lokal.");
    console.log("Microsoft-Anmeldung eingerichtet.");
    console.log(
      `Umleitungs-URI in der App-Registrierung (Web): ${new URL("/api/auth/entra/callback", appUrl)}`,
    );
    console.log(`Anmelde-Link fürs Büro: ${new URL(`/anmelden?betrieb=${values.tenant}`, appUrl)}`);
  }
} finally {
  await close();
}
