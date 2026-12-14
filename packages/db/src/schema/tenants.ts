import { sql } from "drizzle-orm";
import { jsonb, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  appUser,
  authService,
  currentTenantId,
  importService,
  jobService,
  operatorService,
  roleIn,
} from "./_rls";

/** Ein Mandant = ein Betrieb. */
export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    status: text("status", { enum: ["active", "suspended"] })
      .notNull()
      .default("active"),
    /** Betriebsspezifische Konfiguration (z. B. aktive Module). Keine Personendaten. */
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy("tenants_select_own", {
      for: "select",
      to: appUser,
      using: sql`${t.id} = ${currentTenantId}`,
    }),
    pgPolicy("tenants_update_admin", {
      for: "update",
      to: appUser,
      using: sql`${t.id} = ${currentTenantId} and ${roleIn("admin")}`,
      withCheck: sql`${t.id} = ${currentTenantId}`,
    }),
    // Anmeldeschicht prüft nur, ob der Betrieb aktiv ist (GRANT nur auf id, status).
    pgPolicy("tenants_select_auth_service", { for: "select", to: authService, using: sql`true` }),
    // Import-API prüft nur, ob der Betrieb des Schlüssels aktiv ist (GRANT nur auf id, status).
    pgPolicy("tenants_select_import_service", {
      for: "select",
      to: importService,
      using: sql`${t.id} = ${currentTenantId}`,
    }),
    // Job-Dienst: aktive Betriebe und deren Module finden (GRANT nur auf id, status, settings).
    pgPolicy("tenants_select_job", { for: "select", to: jobService, using: sql`true` }),
    // Betreiber-Oberfläche (ADR 0021): alle Betriebe sehen, anlegen, Name/Status/Einstellungen ändern.
    // Kein DELETE (Datenverlust). Spalten begrenzt per GRANT (Migration 0019).
    pgPolicy("tenants_select_operator", { for: "select", to: operatorService, using: sql`true` }),
    pgPolicy("tenants_insert_operator", { for: "insert", to: operatorService, withCheck: sql`true` }),
    pgPolicy("tenants_update_operator", {
      for: "update",
      to: operatorService,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();
