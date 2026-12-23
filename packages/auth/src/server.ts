import { tenants, users } from "@malerhub/db";
import type { AuthDatabase } from "@malerhub/db/auth";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { and, eq } from "drizzle-orm";
import { authSchema, rlsDrizzleAdapter } from "./adapter";
import { findPublicBranding } from "./branding";
import { entraPlugin } from "./entra";
import { consumeInvitation, findOpenInvitation } from "./invitations";
import { DISABLED_PATHS, logger, passkeyWithInvite } from "./passkey-invite";
import { parseEncryptionKey } from "./secret-box";

export interface AuthConfig {
  authDb: AuthDatabase;
  /** Öffentliche Adresse der App, z. B. https://app.example.de (ohne Pfad). */
  baseUrl: string;
  /** Mindestens 32 Zeichen, nur aus der Umgebung. */
  secret: string;
  production: boolean;
  /** Rate Limiting (Standard: nur in Produktion). */
  rateLimit?: boolean;
  /**
   * Eigene Adresse eines Betriebs (ADR 0022): nur Personen dieses Betriebs bekommen eine Sitzung.
   * `baseUrl` ist dann die eigene Adresse (Passkeys und Cookies gelten nur dort).
   */
  tenantId?: string;
  /** Microsoft Entra pro Betrieb (ADR 0015). Ohne Schlüssel abgeschaltet. */
  entra?: { encryptionKey?: string; authority?: string };
}

/** Sitzung 30 Tage, verlängert sich bei Nutzung (Baustelle: nicht ständig neu anmelden). */
const SESSION_DAYS = 30;

/** Ist Person und Betrieb aktiv (und ggf. der verlangte Betrieb)? (Rolle auth_service, vor der Anmeldung) */
async function isActiveUser(authDb: AuthDatabase, userId: string, tenantId?: string): Promise<boolean> {
  const rows = await authDb.withAuthService((tx) =>
    tx
      .select({ id: users.id })
      .from(users)
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(
        and(
          eq(users.id, userId),
          eq(users.status, "active"),
          eq(tenants.status, "active"),
          tenantId === undefined ? undefined : eq(users.tenantId, tenantId),
        ),
      )
      .limit(1),
  );
  return rows.length === 1;
}

export function createAuth(config: AuthConfig) {
  const { authDb } = config;
  const origin = new URL(config.baseUrl).origin;

  return betterAuth({
    appName: "MalerHub",
    baseURL: origin,
    basePath: "/api/auth",
    secret: config.secret,
    trustedOrigins: [origin],
    database: rlsDrizzleAdapter(authDb, authSchema),
    telemetry: { enabled: false },
    logger,
    disabledPaths: DISABLED_PATHS,
    // Fehler im Anmeldeablauf (z. B. Microsoft-Rückleitung) landen auf der Anmeldeseite.
    onAPIError: { errorURL: `${origin}/anmelden` },
    emailAndPassword: { enabled: false },
    advanced: {
      cookiePrefix: "malerhub",
      useSecureCookies: config.production,
      database: { generateId: "uuid" },
    },
    rateLimit: {
      enabled: config.rateLimit ?? config.production,
      storage: "memory",
      window: 60,
      max: 60,
    },
    user: {
      modelName: "users",
      fields: { name: "displayName" },
      additionalFields: {
        tenantId: { type: "string", required: true, input: false },
        roleKey: { type: "string", required: true, input: false },
        status: { type: "string", required: true, input: false },
      },
    },
    session: {
      modelName: "sessions",
      expiresIn: SESSION_DAYS * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
    },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            // Gesperrte Personen/Betriebe bekommen keine Sitzung, auf einer eigenen Adresse nur der eigene Betrieb.
            if (!(await isActiveUser(authDb, session.userId, config.tenantId))) return false;
            // Datensparsamkeit: keine IP-Adresse, keine Browserkennung speichern.
            return { data: { ...session, ipAddress: null, userAgent: null } };
          },
        },
      },
    },
    plugins: [
      ...passkeyWithInvite({
        origin,
        rpName: "MalerHub",
        passkeySchema: { modelName: "passkeys" },
        invites: {
          // Auf einer eigenen Adresse nur Einladungen dieses Betriebs (sonst verbrauchter Link, nutzloser Passkey).
          find: async (token) => {
            const invite = await findOpenInvitation(authDb, token);
            return invite && (config.tenantId === undefined || invite.tenantId === config.tenantId)
              ? invite
              : null;
          },
          branding: async (tenantId) => {
            const row = await findPublicBranding(authDb, { tenantId });
            if (!row) return null;
            const { tenantId: _, ...brand } = row;
            return brand;
          },
          consume: async (token, userId) => (await consumeInvitation(authDb, token, userId)) !== null,
        },
      }),
      entraPlugin({
        authDb,
        encryptionKey: config.entra?.encryptionKey
          ? parseEncryptionKey(config.entra.encryptionKey)
          : undefined,
        authority: config.entra?.authority,
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
