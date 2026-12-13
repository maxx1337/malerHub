import { sql } from "drizzle-orm";
import { index, pgPolicy, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, roleIn } from "./_rls";
import { roles } from "./roles";
import { tenants } from "./tenants";

/**
 * Mitarbeitende eines Betriebs. Bewusst minimal (Datensparsamkeit).
 * Login-Daten (Passkeys, Sessions, Entra) kommen mit Strang 2 (Better Auth).
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    roleKey: text("role_key")
      .notNull()
      .references(() => roles.key),
    displayName: text("display_name").notNull(),
    email: text("email"),
    status: text("status", { enum: ["active", "disabled"] })
      .notNull()
      .default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("users_tenant_idx").on(t.tenantId),
    // E-Mail eindeutig pro Mandant, ohne Groß-/Kleinschreibung.
    uniqueIndex("users_tenant_email_lower_uq").on(t.tenantId, sql`lower(${t.email})`),
    // Büro, Geschäftsführung, Admin sehen alle im Betrieb; Worker nur sich selbst.
    pgPolicy("users_select", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin", "office", "management")} or ${t.id} = ${currentUserId})`,
    }),
    // Büro darf Mitarbeitende anlegen/ändern, aber niemanden zum Admin machen.
    pgPolicy("users_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or (${roleIn("office")} and ${t.roleKey} <> 'admin'))`,
    }),
    pgPolicy("users_update", {
      for: "update",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or (${roleIn("office")} and ${t.roleKey} <> 'admin'))`,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or ${t.roleKey} <> 'admin')`,
    }),
    pgPolicy("users_delete", {
      for: "delete",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
  ],
).enableRLS();
