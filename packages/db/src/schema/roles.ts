import { sql } from "drizzle-orm";
import { pgPolicy, pgTable, smallint, text } from "drizzle-orm/pg-core";
import { appUser } from "./_rls";

/** Feste Rollen-Schlüssel. Neue Rollen nur per Migration + ADR. */
export const ROLE_KEYS = ["admin", "office", "management", "worker"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/**
 * Globale Referenztabelle der Rollen (keine Mandantendaten, daher ohne tenant_id).
 * Für die App nur lesbar.
 */
export const roles = pgTable(
  "roles",
  {
    key: text("key").primaryKey(),
    label: text("label").notNull(),
    sortOrder: smallint("sort_order").notNull().default(0),
  },
  () => [pgPolicy("roles_select", { for: "select", to: appUser, using: sql`true` })],
).enableRLS();
