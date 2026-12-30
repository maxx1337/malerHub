import { sql } from "drizzle-orm";
import { check, integer, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, authService, currentTenantId, jobService, roleIn } from "./_rls";
import { tenants } from "./tenants";

/**
 * Erscheinungsbild je Betrieb (eine Zeile): Anzeigename, Symbol, Logo und Kontaktdaten des Betriebs
 * (keine Personendaten). Fehlt die Zeile oder ein Wert, gilt der MalerHub-Standard. Die Bilder liegen
 * im Dateispeicher unter `branding/<tenantId>/<version>/…`.
 */
export const tenantBranding = pgTable(
  "tenant_branding",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Öffentliche Kennung in Icon- und Manifest-Adressen (verrät die Betriebs-ID nicht). */
    publicId: uuid("public_id").notNull().unique().defaultRandom(),
    displayName: text("display_name"),
    /** Name unter dem App-Symbol. */
    shortName: text("short_name"),
    iconBackground: text("icon_background").notNull().default("#ffffff"),
    /** Akzentfarbe des Betriebs (ADR 0034). `null`: MalerHub-Standard. */
    accentColor: text("accent_color"),
    /** Neue Version je Bild, damit Handys und Browser die neue Adresse laden. */
    iconVersion: text("icon_version"),
    logoVersion: text("logo_version"),
    logoWidth: integer("logo_width"),
    logoHeight: integer("logo_height"),
    address: text("address"),
    phone: text("phone"),
    email: text("email"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("tenant_branding_name_ck", sql`char_length(${t.displayName}) between 1 and 40`),
    check("tenant_branding_short_ck", sql`char_length(${t.shortName}) between 1 and 12`),
    check("tenant_branding_color_ck", sql`${t.iconBackground} ~ '^#[0-9a-f]{6}$'`),
    check("tenant_branding_accent_ck", sql`${t.accentColor} ~ '^#[0-9a-f]{6}$'`),
    pgPolicy("tenant_branding_select", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId}`,
    }),
    pgPolicy("tenant_branding_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
    pgPolicy("tenant_branding_update", {
      for: "update",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
      withCheck: sql`${t.tenantId} = ${currentTenantId}`,
    }),
    // Vor der Anmeldung (eigene Adresse, Manifest, Icons): nur Name, Farbe und Bilder (GRANT auf Spalten).
    pgPolicy("tenant_branding_select_auth_service", { for: "select", to: authService, using: sql`true` }),
    // Jobs: Symbol für Benachrichtigungen.
    pgPolicy("tenant_branding_select_job", {
      for: "select",
      to: jobService,
      using: sql`${t.tenantId} = ${currentTenantId}`,
    }),
  ],
).enableRLS();
