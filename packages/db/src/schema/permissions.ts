import { sql } from "drizzle-orm";
import { check, index, pgPolicy, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, roleIn } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Rechte, die ein Betrieb zusätzlich freischalten darf (ADR 0031). Obergrenze: alles andere bleibt
 * fest bei den Rollen aus `packages/auth/src/permissions.ts`. Neue Einträge nur mit Migration
 * (CHECK unten) und passenden Policies.
 */
export const GRANTABLE_PERMISSIONS = [
  "reports.view",
  "reports.manage",
  "announcements.manage",
  "license.view",
  "license.manage",
  "license.review",
  "training.view",
  "training.manage",
  "training.instruct",
] as const;
export type GrantablePermission = (typeof GRANTABLE_PERMISSIONS)[number];

/** Nur diese Rollen bekommen Freischaltungen; Admin und Büro haben die Rechte ohnehin. */
export const GRANTABLE_ROLES = ["management", "worker"] as const;
export type GrantableRole = (typeof GRANTABLE_ROLES)[number];

/** Ein freigeschaltetes Recht schließt diese mit ein (z. B. Erledigen setzt Sehen voraus). */
export const GRANT_IMPLIES: Readonly<Partial<Record<GrantablePermission, readonly GrantablePermission[]>>> = {
  "reports.manage": ["reports.view"],
  "license.manage": ["license.view"],
  "license.review": ["license.view"],
  "training.manage": ["training.view"],
  "training.instruct": ["training.view"],
};

const sqlList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

/** Freischaltung für alle Personen einer Rolle im Betrieb. */
export const rolePermissions = pgTable(
  "role_permissions",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    roleKey: text("role_key").notNull(),
    permission: text("permission").notNull(),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.roleKey, t.permission] }),
    check("role_permissions_permission_ck", sql`${t.permission} in (${sqlList(GRANTABLE_PERMISSIONS)})`),
    check("role_permissions_role_ck", sql`${t.roleKey} in (${sqlList(GRANTABLE_ROLES)})`),
    // Lesen: alle im Betrieb (für die eigene Rechteprüfung nötig, enthält keine Personendaten).
    pgPolicy("role_permissions_select", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId}`,
    }),
    pgPolicy("role_permissions_insert_admin", {
      for: "insert",
      to: appUser,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
    pgPolicy("role_permissions_delete_admin", {
      for: "delete",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
  ],
).enableRLS();

/** Zuständigkeit: Freischaltung für eine einzelne Person. */
export const userPermissions = pgTable(
  "user_permissions",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.permission] }),
    index("user_permissions_tenant_idx").on(t.tenantId),
    check("user_permissions_permission_ck", sql`${t.permission} in (${sqlList(GRANTABLE_PERMISSIONS)})`),
    // Lesen: die eigene Person (für die Rechteprüfung) und Admins (Verwaltung).
    pgPolicy("user_permissions_select", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and (${t.userId} = ${currentUserId} or ${roleIn("admin")})`,
    }),
    // Nur für Personen des eigenen Betriebs (Unterabfrage unter RLS von `users`).
    pgPolicy("user_permissions_insert_admin", {
      for: "insert",
      to: appUser,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")} and exists (select 1 from users u where u.id = ${t.userId} and u.tenant_id = ${currentTenantId})`,
    }),
    pgPolicy("user_permissions_delete_admin", {
      for: "delete",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
  ],
).enableRLS();
