import { passkey } from "@better-auth/passkey";
import { tenants, users } from "@malerhub/db";
import type { AuthDatabase } from "@malerhub/db/auth";
import type { BetterAuthPlugin } from "better-auth";
import { betterAuth } from "better-auth";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, eq } from "drizzle-orm";
import * as z from "zod";
import { rlsDrizzleAdapter } from "./adapter";
import { entraPlugin } from "./entra";
import { consumeInvitation, findOpenInvitation } from "./invitations";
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
  /** Microsoft Entra pro Betrieb (ADR 0015). Ohne Schlüssel abgeschaltet. */
  entra?: { encryptionKey?: string; authority?: string };
}

/** Sitzung 30 Tage, verlängert sich bei Nutzung (Baustelle: nicht ständig neu anmelden). */
const SESSION_DAYS = 30;
/** Cookie zwischen „Einladung öffnen“ und „Passkey anlegen“. */
const INVITE_COOKIE = "invite";
const INVITE_COOKIE_MAX_AGE = 15 * 60;

/** Endpunkte von Better Auth, die wir nicht anbieten (kein Passwort, Stammdaten pflegt das Büro). */
const DISABLED_PATHS = [
  "/sign-up/email",
  "/sign-in/email",
  "/sign-in/username",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  "/set-password",
  "/verify-email",
  "/send-verification-email",
  "/update-user",
  "/change-email",
  "/delete-user",
  "/link-social",
  "/unlink-account",
];

/** Keine Personendaten in Logs: nur Stufe und Meldungstext, nie die Zusatzobjekte. */
const logger = {
  level: "warn" as const,
  log: (level: "error" | "warn" | "info" | "debug", message: string) => {
    const line = `[auth] ${message}`;
    if (level === "error") console.error(line);
    else console.warn(line);
  },
};

/** Ist Person und Betrieb aktiv? (Rolle auth_service, vor der Anmeldung) */
async function isActiveUser(authDb: AuthDatabase, userId: string): Promise<boolean> {
  const rows = await authDb.withAuthService((tx) =>
    tx
      .select({ id: users.id })
      .from(users)
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(and(eq(users.id, userId), eq(users.status, "active"), eq(tenants.status, "active")))
      .limit(1),
  );
  return rows.length === 1;
}

/**
 * Einladungslink einlösen, Teil 1: Token prüfen und für die Passkey-Einrichtung
 * in einem kurzlebigen, signierten httpOnly-Cookie merken. Das Token steht nie
 * in einer URL, die der Server sieht.
 */
function invitePlugin(authDb: AuthDatabase) {
  return {
    id: "malerhub-invite",
    endpoints: {
      startInvite: createAuthEndpoint(
        "/invite/start",
        { method: "POST", body: z.object({ token: z.string().max(100) }) },
        async (ctx) => {
          const invite = await findOpenInvitation(authDb, ctx.body.token);
          if (!invite) {
            throw new APIError("BAD_REQUEST", {
              code: "INVITE_INVALID",
              message: "Der Einladungslink ist ungültig oder abgelaufen.",
            });
          }
          const cookie = ctx.context.createAuthCookie(INVITE_COOKIE, { maxAge: INVITE_COOKIE_MAX_AGE });
          await ctx.setSignedCookie(cookie.name, ctx.body.token, ctx.context.secret, {
            ...cookie.attributes,
            sameSite: "strict",
            maxAge: INVITE_COOKIE_MAX_AGE,
          });
          return ctx.json({ displayName: invite.displayName });
        },
      ),
    },
    rateLimit: [{ pathMatcher: (path: string) => path === "/invite/start", window: 300, max: 10 }],
  } satisfies BetterAuthPlugin;
}

export function createAuth(config: AuthConfig) {
  const { authDb } = config;
  const origin = new URL(config.baseUrl).origin;

  const readInviteToken = async (ctx: {
    context: { secret: string; createAuthCookie: (name: string) => { name: string } };
    getSignedCookie: (name: string, secret: string) => Promise<string | null | false>;
  }) => {
    const name = ctx.context.createAuthCookie(INVITE_COOKIE).name;
    const token = await ctx.getSignedCookie(name, ctx.context.secret);
    return typeof token === "string" ? token : null;
  };

  return betterAuth({
    appName: "MalerHub",
    baseURL: origin,
    basePath: "/api/auth",
    secret: config.secret,
    trustedOrigins: [origin],
    database: rlsDrizzleAdapter(authDb),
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
            // Gesperrte Personen/Betriebe bekommen keine Sitzung.
            if (!(await isActiveUser(authDb, session.userId))) return false;
            // Datensparsamkeit: keine IP-Adresse, keine Browserkennung speichern.
            return { data: { ...session, ipAddress: null, userAgent: null } };
          },
        },
      },
    },
    plugins: [
      passkey({
        rpID: new URL(origin).hostname,
        rpName: "MalerHub",
        origin,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        schema: { passkey: { modelName: "passkeys" } },
        registration: {
          // Ohne Sitzung nur mit gültigem Einladungs-Cookie (Teil 2 der Einladung).
          requireSession: false,
          resolveUser: async ({ ctx }) => {
            const invite = await findOpenInvitation(authDb, await readInviteToken(ctx));
            if (!invite) {
              throw new APIError("UNAUTHORIZED", {
                code: "INVITE_INVALID",
                message: "Der Einladungslink ist ungültig oder abgelaufen.",
              });
            }
            return { id: invite.userId, name: invite.displayName, displayName: invite.displayName };
          },
          afterVerification: async ({ ctx, user }) => {
            // Angemeldet: weiteres Gerät für sich selbst hinzufügen.
            const session = await getSessionFromCtx(ctx);
            if (session?.user.id === user.id) return { name: "Passkey" };
            // Sonst nur mit gültiger Einladung, die dabei verbraucht wird.
            const token = await readInviteToken(ctx);
            const used = token ? await consumeInvitation(authDb, token, user.id) : null;
            if (!used) {
              throw new APIError("BAD_REQUEST", {
                code: "INVITE_INVALID",
                message: "Der Einladungslink ist ungültig oder abgelaufen.",
              });
            }
            // Einlösung bleibt über invitations.used_at nachvollziehbar (benutzte Einladungen werden nicht aufgeräumt).
            const cookie = ctx.context.createAuthCookie(INVITE_COOKIE);
            ctx.setCookie(cookie.name, "", { ...cookie.attributes, maxAge: 0 });
            return { name: "Passkey" };
          },
        },
      }),
      invitePlugin(authDb),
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
