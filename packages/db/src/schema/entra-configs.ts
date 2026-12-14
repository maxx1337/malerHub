import { sql } from "drizzle-orm";
import { boolean, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, authService, currentTenantId, operatorService, roleIn } from "./_rls";
import { tenants } from "./tenants";

/**
 * Microsoft-Entra-Anmeldung pro Betrieb (optional, ADR 0015).
 * Eine App-Registrierung im Verzeichnis des Betriebs (single-tenant).
 * Das Client-Secret liegt nur AES-256-GCM-verschlüsselt vor (Schlüssel aus Env).
 * Pflege durch den Betreiber (Skript `pnpm auth:entra`), lesen nur `auth_service`;
 * Admins sehen, ob und wie es eingerichtet ist (ohne Secret).
 */
export const entraConfigs = pgTable(
  "entra_configs",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Verzeichnis-ID (Tenant-ID) in Microsoft Entra. */
    directoryId: uuid("directory_id").notNull(),
    clientId: text("client_id").notNull(),
    clientSecretEnc: text("client_secret_enc").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy("entra_configs_select_auth_service", { for: "select", to: authService, using: sql`true` }),
    pgPolicy("entra_configs_select_admin", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
    // Betreiber-Oberfläche: im gewählten Betrieb einrichten/abschalten (Secret nur schreiben, ADR 0021).
    ...(["select", "insert", "update"] as const).map((op) =>
      pgPolicy(`entra_configs_${op}_operator`, {
        for: op,
        to: operatorService,
        ...(op === "insert" ? {} : { using: sql`${t.tenantId} = ${currentTenantId}` }),
        ...(op === "select" ? {} : { withCheck: sql`${t.tenantId} = ${currentTenantId}` }),
      }),
    ),
  ],
).enableRLS();
