import { sql } from "drizzle-orm";
import { boolean, index, integer, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { authService, currentUserId, operatorService } from "./_rls";

/*
 * Betreiber-Konten (ADR 0021). Global, ohne Mandantenbezug: Betreiber sind keine
 * Mitarbeitenden eines Betriebs. Anmeldung (zweite Better-Auth-Instanz) nur über
 * `auth_service`; Anlegen/Sperren nur per Kommandozeile (Owner-Verbindung).
 * Die App-Rolle `app_user` hat keinerlei Rechte auf diese Tabellen.
 */

const authServiceAll = (name: string) =>
  pgPolicy(`${name}_auth_service`, { for: "all", to: authService, using: sql`true`, withCheck: sql`true` });

export const operators = pgTable(
  "operators",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    displayName: text("display_name").notNull(),
    /** Von Better Auth erwartet; nur zum Wiedererkennen, kein Login per E-Mail. */
    email: text("email"),
    emailVerified: boolean("email_verified").notNull().default(false),
    status: text("status", { enum: ["active", "disabled"] })
      .notNull()
      .default("active"),
    /** Einladung zum Einrichten des Passkeys: nur SHA-256-Hash, 24 h, einmalig. */
    inviteTokenHash: text("invite_token_hash").unique(),
    inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    authServiceAll("operators"),
    // Betreiber-Oberfläche: nur die eigene Zeile (Status prüfen, Name anzeigen).
    pgPolicy("operators_select_self", {
      for: "select",
      to: operatorService,
      using: sql`id = ${currentUserId}`,
    }),
  ],
).enableRLS();

/** Sitzungen der Betreiber. Ohne IP-Adresse und Browserkennung (immer NULL). */
export const operatorSessions = pgTable(
  "operator_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operatorId: uuid("operator_id")
      .notNull()
      .references(() => operators.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("operator_sessions_operator_idx").on(t.operatorId), authServiceAll("operator_sessions")],
).enableRLS();

/** Passkeys der Betreiber (nur öffentlicher Schlüssel). */
export const operatorPasskeys = pgTable(
  "operator_passkeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operatorId: uuid("operator_id")
      .notNull()
      .references(() => operators.id, { onDelete: "cascade" }),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull().unique(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("operator_passkeys_operator_idx").on(t.operatorId), authServiceAll("operator_passkeys")],
).enableRLS();
