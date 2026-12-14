import { sql } from "drizzle-orm";
import { index, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  appUser,
  authService,
  currentTenantId,
  currentUserId,
  jobService,
  operatorService,
  roleIn,
} from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Einladungslinks zum Einrichten der Anmeldung (Passkey).
 * Gespeichert wird nur der SHA-256-Hash des Tokens. Gültig 24 h, einmalig.
 * Büro darf niemanden mit Admin-Rolle einladen.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    const mayInvite = sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or (${roleIn("office")} and exists (
      select 1 from users u where u.id = ${t.userId} and u.tenant_id = ${currentTenantId} and u.role_key <> 'admin')))`;
    // Betreiber: nur Einladungen für Admins (users-Policy des Betreibers zeigt nur Admins).
    const forAdmin = sql`${t.tenantId} = ${currentTenantId} and exists (
      select 1 from users u where u.id = ${t.userId} and u.tenant_id = ${currentTenantId} and u.role_key = 'admin')`;
    return [
      index("invitations_tenant_user_idx").on(t.tenantId, t.userId),
      pgPolicy("invitations_select_operator", { for: "select", to: operatorService, using: forAdmin }),
      pgPolicy("invitations_insert_operator", {
        for: "insert",
        to: operatorService,
        withCheck: sql`${forAdmin} and ${t.createdBy} is null and ${t.usedAt} is null`,
      }),
      pgPolicy("invitations_delete_operator", {
        for: "delete",
        to: operatorService,
        using: sql`${forAdmin} and ${t.usedAt} is null`,
      }),
      pgPolicy("invitations_select", {
        for: "select",
        to: appUser,
        using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin", "office")}`,
      }),
      pgPolicy("invitations_insert", {
        for: "insert",
        to: appUser,
        withCheck: sql`${mayInvite} and ${t.createdBy} = ${currentUserId} and ${t.usedAt} is null`,
      }),
      pgPolicy("invitations_delete", { for: "delete", to: appUser, using: mayInvite }),
      // Einlösen vor der Anmeldung (nur used_at setzen, siehe GRANT in Migration 0003).
      pgPolicy("invitations_select_auth_service", { for: "select", to: authService, using: sql`true` }),
      pgPolicy("invitations_update_auth_service", {
        for: "update",
        to: authService,
        using: sql`${t.usedAt} is null`,
        withCheck: sql`true`,
      }),
      // Aufräum-Job: nur abgelaufene, nie benutzte Links sehen und löschen (benutzte bleiben als Nachweis).
      ...(["select", "delete"] as const).map((op) =>
        pgPolicy(`invitations_${op}_expired_job`, {
          for: op,
          to: jobService,
          using: sql`${t.tenantId} = ${currentTenantId} and ${t.usedAt} is null and ${t.expiresAt} < now()`,
        }),
      ),
    ];
  },
).enableRLS();
