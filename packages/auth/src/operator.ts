import { operatorPasskeys, operatorSessions, operators, verifications } from "@malerhub/db";
import type { AuthDatabase } from "@malerhub/db/auth";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { and, eq, gt } from "drizzle-orm";
import { rlsDrizzleAdapter } from "./adapter";
import { DISABLED_PATHS, logger, passkeyWithInvite } from "./passkey-invite";
import { hashInviteToken, isWellFormedInviteToken } from "./tokens";

/**
 * Anmeldung der Betreiber (ADR 0021): zweite Better-Auth-Instanz, getrennt von der App.
 * Nur Passkey, Einrichtung per Einladungslink (`pnpm auth:operator`), eigene Adresse
 * (`OPERATOR_URL`), eigene Cookies, Sitzung 8 Stunden ohne Verlängerung.
 */
export const OPERATOR_AUTH_PATH = "/api/betreiber/auth";
const SESSION_HOURS = 8;

export interface OperatorAuthConfig {
  authDb: AuthDatabase;
  /** Öffentliche Adresse der Betreiber-Oberfläche, z. B. https://betreiber.example.de. */
  baseUrl: string;
  secret: string;
  production: boolean;
  rateLimit?: boolean;
}

/** Einladung eines aktiven Betreibers (vor der Anmeldung, Rolle auth_service). */
export async function findOperatorInvite(
  authDb: AuthDatabase,
  token: unknown,
  now = new Date(),
): Promise<{ userId: string; displayName: string } | null> {
  if (!isWellFormedInviteToken(token)) return null;
  const [row] = await authDb.withAuthService((tx) =>
    tx
      .select({ userId: operators.id, displayName: operators.displayName })
      .from(operators)
      .where(
        and(
          eq(operators.inviteTokenHash, hashInviteToken(token)),
          gt(operators.inviteExpiresAt, now),
          eq(operators.status, "active"),
        ),
      ),
  );
  return row ?? null;
}

/** Löst die Einladung genau einmal ein (Hash wird gelöscht). */
export async function consumeOperatorInvite(
  authDb: AuthDatabase,
  token: string,
  operatorId: string,
  now = new Date(),
): Promise<boolean> {
  if (!isWellFormedInviteToken(token)) return false;
  const rows = await authDb.withAuthService((tx) =>
    tx
      .update(operators)
      .set({ inviteTokenHash: null, inviteExpiresAt: null, updatedAt: now })
      .where(
        and(
          eq(operators.id, operatorId),
          eq(operators.inviteTokenHash, hashInviteToken(token)),
          gt(operators.inviteExpiresAt, now),
          eq(operators.status, "active"),
        ),
      )
      .returning({ id: operators.id }),
  );
  return rows.length === 1;
}

async function isActiveOperator(authDb: AuthDatabase, operatorId: string): Promise<boolean> {
  const rows = await authDb.withAuthService((tx) =>
    tx
      .select({ id: operators.id })
      .from(operators)
      .where(and(eq(operators.id, operatorId), eq(operators.status, "active"))),
  );
  return rows.length === 1;
}

export function createOperatorAuth(config: OperatorAuthConfig) {
  const { authDb } = config;
  const origin = new URL(config.baseUrl).origin;

  return betterAuth({
    appName: "MalerHub Betreiber",
    baseURL: origin,
    basePath: OPERATOR_AUTH_PATH,
    secret: config.secret,
    trustedOrigins: [origin],
    database: rlsDrizzleAdapter(authDb, {
      operators,
      operator_sessions: operatorSessions,
      operator_passkeys: operatorPasskeys,
      verifications,
    }),
    telemetry: { enabled: false },
    logger,
    disabledPaths: [...DISABLED_PATHS, "/sign-in/social", "/list-accounts", "/account-info"],
    onAPIError: { errorURL: `${origin}/betreiber/anmelden` },
    emailAndPassword: { enabled: false },
    advanced: {
      cookiePrefix: "malerhub-op",
      useSecureCookies: config.production,
      database: { generateId: "uuid" },
    },
    rateLimit: {
      enabled: config.rateLimit ?? config.production,
      storage: "memory",
      window: 60,
      max: 30,
    },
    user: {
      modelName: "operators",
      fields: { name: "displayName" },
      additionalFields: { status: { type: "string", required: true, input: false } },
    },
    session: {
      modelName: "operator_sessions",
      fields: { userId: "operatorId" },
      expiresIn: SESSION_HOURS * 60 * 60,
      disableSessionRefresh: true,
    },
    verification: { modelName: "verifications" },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (!(await isActiveOperator(authDb, session.userId))) return false;
            return { data: { ...session, ipAddress: null, userAgent: null } };
          },
        },
      },
    },
    plugins: [
      ...passkeyWithInvite({
        origin,
        rpName: "MalerHub Betreiber",
        passkeySchema: { modelName: "operator_passkeys", fields: { userId: "operatorId" } },
        invites: {
          find: (token) => findOperatorInvite(authDb, token),
          consume: (token, operatorId) => consumeOperatorInvite(authDb, token, operatorId),
        },
      }),
      nextCookies(),
    ],
  });
}

export type OperatorAuth = ReturnType<typeof createOperatorAuth>;
