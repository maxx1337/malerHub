/**
 * Betreiber-Werkzeug: Module eines Betriebs ein-/ausschalten (`tenants.settings.modules`).
 * Läuft mit der Owner-Verbindung (MIGRATION_DATABASE_URL).
 *
 *   pnpm db:module --tenant muster-maler --list
 *   pnpm db:module --tenant muster-maler --enable license-check
 *   pnpm db:module --tenant muster-maler --disable license-check
 *
 * Ausschalten löscht keine Daten; die Seiten des Moduls sind dann nicht mehr erreichbar.
 */
import { parseArgs } from "node:util";
import { eq, sql } from "drizzle-orm";
import { connectPostgres, requireOwnerUrl } from "../src/admin";
import { tenants } from "../src/schema";

const KNOWN_MODULES = ["license-check", "reports", "announcements", "training"];

const { values } = parseArgs({
  options: {
    tenant: { type: "string" },
    enable: { type: "string" },
    disable: { type: "string" },
    list: { type: "boolean" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!values.tenant) fail("--tenant <slug> angeben.");
const change = values.enable ?? values.disable;
if (change && !KNOWN_MODULES.includes(change))
  fail(`Unbekanntes Modul. Bekannt: ${KNOWN_MODULES.join(", ")}`);

const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });
try {
  const [tenant] = await db
    .select({ id: tenants.id, settings: tenants.settings })
    .from(tenants)
    .where(eq(tenants.slug, values.tenant));
  if (!tenant) fail("Betrieb nicht gefunden.");
  const current = Array.isArray(tenant.settings.modules) ? (tenant.settings.modules as string[]) : [];
  let next = current;
  if (values.enable) next = [...new Set([...current, values.enable])];
  if (values.disable) next = current.filter((m) => m !== values.disable);
  if (next !== current) {
    await db
      .update(tenants)
      .set({
        settings: sql`jsonb_set(${tenants.settings}, '{modules}', ${JSON.stringify(next)}::jsonb, true)`,
        updatedAt: sql`now()`,
      })
      .where(eq(tenants.id, tenant.id));
  }
  console.log(`Module: ${next.length > 0 ? next.join(", ") : "keine"}`);
} finally {
  await close();
}
