import { passkey } from "@better-auth/passkey";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import * as z from "zod";

/** Cookie zwischen „Einladung öffnen“ und „Passkey anlegen“. */
const INVITE_COOKIE = "invite";
const INVITE_COOKIE_MAX_AGE = 15 * 60;

const inviteInvalid = (status: "BAD_REQUEST" | "UNAUTHORIZED") =>
  new APIError(status, {
    code: "INVITE_INVALID",
    message: "Der Einladungslink ist ungültig oder abgelaufen.",
  });

/** Endpunkte von Better Auth, die wir nicht anbieten (kein Passwort, Stammdaten pflegt das Büro). */
export const DISABLED_PATHS = [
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
export const logger = {
  level: "warn" as const,
  log: (level: "error" | "warn" | "info" | "debug", message: string) => {
    const line = `[auth] ${message}`;
    if (level === "error") console.error(line);
    else console.warn(line);
  },
};

export interface InviteStore {
  /** Offene Einladung zum Token (Person/Betreiber aktiv), sonst `null`. */
  find(token: string | null): Promise<{ userId: string; displayName: string; tenantId?: string } | null>;
  /** Öffentliches Erscheinungsbild des Betriebs der Einladung (Logo und Name auf der Einladungsseite). */
  branding?(tenantId: string): Promise<Record<string, unknown> | null>;
  /** Löst genau einmal ein; `false`, wenn ungültig oder für jemand anderen. */
  consume(token: string, userId: string): Promise<boolean>;
}

type CookieCtx = {
  context: { secret: string; createAuthCookie: (name: string) => { name: string } };
  getSignedCookie: (name: string, secret: string) => Promise<string | null | false>;
};

async function readInviteToken(ctx: CookieCtx): Promise<string | null> {
  const name = ctx.context.createAuthCookie(INVITE_COOKIE).name;
  const token = await ctx.getSignedCookie(name, ctx.context.secret);
  return typeof token === "string" ? token : null;
}

/**
 * Passkey-Anmeldung mit Einrichtung per Einladungslink (ADR 0014, auch für Betreiber, ADR 0021).
 *
 * Teil 1 (`POST /invite/start`): Token prüfen und in einem kurzlebigen, signierten httpOnly-Cookie
 * merken – das Token steht nie in einer URL, die der Server sieht.
 * Teil 2: Passkey anlegen; ohne Sitzung nur mit gültigem Einladungs-Cookie, das dabei verbraucht wird.
 */
export function passkeyWithInvite(opts: {
  origin: string;
  rpName: string;
  invites: InviteStore;
  passkeySchema: { modelName: string; fields?: Record<string, string> };
}): BetterAuthPlugin[] {
  const { invites } = opts;
  const invitePlugin = {
    id: "malerhub-invite",
    endpoints: {
      startInvite: createAuthEndpoint(
        "/invite/start",
        { method: "POST", body: z.object({ token: z.string().max(100) }) },
        async (ctx) => {
          const invite = await invites.find(ctx.body.token);
          if (!invite) throw inviteInvalid("BAD_REQUEST");
          const cookie = ctx.context.createAuthCookie(INVITE_COOKIE, { maxAge: INVITE_COOKIE_MAX_AGE });
          await ctx.setSignedCookie(cookie.name, ctx.body.token, ctx.context.secret, {
            ...cookie.attributes,
            sameSite: "strict",
            maxAge: INVITE_COOKIE_MAX_AGE,
          });
          // Nur, was ohnehin öffentlich ist (Name, Bildadressen), und nur mit gültigem Token.
          const brand = invite.tenantId ? await invites.branding?.(invite.tenantId) : null;
          return ctx.json({ displayName: invite.displayName, ...(brand && { brand }) });
        },
      ),
    },
    rateLimit: [{ pathMatcher: (path: string) => path === "/invite/start", window: 300, max: 10 }],
  } satisfies BetterAuthPlugin;

  return [
    passkey({
      rpID: new URL(opts.origin).hostname,
      rpName: opts.rpName,
      origin: opts.origin,
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      schema: { passkey: opts.passkeySchema },
      registration: {
        requireSession: false,
        resolveUser: async ({ ctx }) => {
          const invite = await invites.find(await readInviteToken(ctx));
          if (!invite) throw inviteInvalid("UNAUTHORIZED");
          return { id: invite.userId, name: invite.displayName, displayName: invite.displayName };
        },
        afterVerification: async ({ ctx, user }) => {
          // Angemeldet: weiteres Gerät für sich selbst hinzufügen.
          const session = await getSessionFromCtx(ctx);
          if (session?.user.id === user.id) return { name: "Passkey" };
          // Sonst nur mit gültiger Einladung, die dabei verbraucht wird (bleibt als Nachweis erhalten).
          const token = await readInviteToken(ctx);
          if (!token || !(await invites.consume(token, user.id))) throw inviteInvalid("BAD_REQUEST");
          const cookie = ctx.context.createAuthCookie(INVITE_COOKIE);
          ctx.setCookie(cookie.name, "", { ...cookie.attributes, maxAge: 0 });
          return { name: "Passkey" };
        },
      },
    }),
    invitePlugin,
  ];
}
