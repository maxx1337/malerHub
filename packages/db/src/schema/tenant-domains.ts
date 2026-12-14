import { sql } from "drizzle-orm";
import { pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, authService, currentTenantId, jobService, operatorService } from "./_rls";
import { tenants } from "./tenants";

/**
 * Eigene Adresse eines Betriebs (ADR 0022), z. B. `app.betrieb.de` per CNAME auf die App.
 * Eine pro Betrieb. Gilt erst nach Bestätigung per TXT-Eintrag (`verified_at`); erst dann
 * bekommt sie ein TLS-Zertifikat und eine eigene Anmeldung (Passkeys gelten pro Domain).
 * Pflege durch den Betreiber; Anmeldeschicht liest, um den Host einem Betrieb zuzuordnen.
 */
export const tenantDomains = pgTable(
  "tenant_domains",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Hostname, klein geschrieben, ohne Port (siehe `normalizeCustomDomain`). */
    hostname: text("hostname").notNull().unique(),
    /** Wert des TXT-Eintrags `_malerhub-verify.<hostname>` (zufällig, kein Geheimnis). */
    verificationToken: text("verification_token").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Anmeldeschicht und TLS-Freigabe (Caddy) ordnen Hosts ohne Mandanten-Kontext zu.
    pgPolicy("tenant_domains_select_auth_service", { for: "select", to: authService, using: sql`true` }),
    // App und Jobs: eigene Adresse für Links (Einladungen, E-Mails).
    pgPolicy("tenant_domains_select_own", {
      for: "select",
      to: [appUser, jobService],
      using: sql`${t.tenantId} = ${currentTenantId}`,
    }),
    ...(["select", "insert", "update", "delete"] as const).map((op) =>
      pgPolicy(`tenant_domains_${op}_operator`, {
        for: op,
        to: operatorService,
        ...(op === "insert" ? {} : { using: sql`${t.tenantId} = ${currentTenantId}` }),
        ...(op === "select" || op === "delete" ? {} : { withCheck: sql`${t.tenantId} = ${currentTenantId}` }),
      }),
    ),
  ],
).enableRLS();
