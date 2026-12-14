import { accounts, entraConfigs, tenants, users } from "@malerhub/db";
import type { AuthDatabase } from "@malerhub/db/auth";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";
import { createAuthorizationURL, generateState, parseState, verifyProviderIdToken } from "better-auth/oauth2";
import { microsoft } from "better-auth/social-providers";
import { and, eq, sql } from "drizzle-orm";
import { decodeJwt } from "jose";
import * as z from "zod";
import { decryptSecret } from "./secret-box";

/** Kennung in `accounts.provider_id`; `account_id` = `<Verzeichnis-ID>:<oid>`. */
export const ENTRA_PROVIDER_ID = "microsoft-entra";
const SCOPES = ["openid", "profile", "email"];
const DEFAULT_AUTHORITY = "https://login.microsoftonline.com";

export interface EntraOptions {
  authDb: AuthDatabase;
  /** 32-Byte-Schlüssel für Client-Secrets. Ohne Schlüssel ist Entra abgeschaltet. */
  encryptionKey?: Buffer;
  /** Nur für Tests (Mock-Identitätsanbieter). */
  authority?: string;
}

interface EntraConfig {
  tenantId: string;
  directoryId: string;
  clientId: string;
  clientSecretEnc: string;
}

const configColumns = {
  tenantId: entraConfigs.tenantId,
  directoryId: entraConfigs.directoryId,
  clientId: entraConfigs.clientId,
  clientSecretEnc: entraConfigs.clientSecretEnc,
};

/** Aktive Konfiguration eines aktiven Betriebs, per Kürzel oder ID. */
async function loadConfig(
  authDb: AuthDatabase,
  by: { slug: string } | { tenantId: string },
): Promise<EntraConfig | null> {
  const rows = await authDb.withAuthService((tx) =>
    tx
      .select(configColumns)
      .from(entraConfigs)
      .innerJoin(tenants, eq(tenants.id, entraConfigs.tenantId))
      .where(
        and(
          "slug" in by ? eq(tenants.slug, by.slug) : eq(tenants.id, by.tenantId),
          eq(entraConfigs.enabled, true),
          eq(tenants.status, "active"),
        ),
      )
      .limit(1),
  );
  return rows[0] ?? null;
}

/**
 * Person zur Microsoft-Anmeldung finden – immer nur im Betrieb, dem das
 * Verzeichnis zugeordnet ist. Erstanmeldung: Verknüpfung über die E-Mail,
 * die das Büro in MalerHub eingetragen hat (eindeutig im Betrieb). Danach nur
 * noch über die unveränderliche Objekt-ID (`oid`). Legt nie Personen an.
 */
export async function resolveEntraUser(
  authDb: AuthDatabase,
  tenantId: string,
  accountKey: string,
  email: string | null,
): Promise<string | null> {
  return authDb.withAuthService(async (tx) => {
    const [linked] = await tx
      .select({ userId: accounts.userId, tenantId: users.tenantId, status: users.status })
      .from(accounts)
      .innerJoin(users, eq(users.id, accounts.userId))
      .where(and(eq(accounts.providerId, ENTRA_PROVIDER_ID), eq(accounts.accountId, accountKey)))
      .limit(1);
    if (linked) return linked.tenantId === tenantId && linked.status === "active" ? linked.userId : null;
    if (!email) return null;
    const candidates = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.tenantId, tenantId),
          eq(users.status, "active"),
          sql`lower(${users.email}) = lower(${email})`,
        ),
      )
      .limit(2);
    const [only] = candidates;
    if (!only || candidates.length !== 1) return null;
    // Schon mit einem Microsoft-Konto verknüpft: kein zweites über die E-Mail
    // (E-Mail-Claims sind im Verzeichnis änderbar). Lösen über „Zugang zurücksetzen“.
    const [existing] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, only.id), eq(accounts.providerId, ENTRA_PROVIDER_ID)))
      .limit(1);
    if (existing) return null;
    await tx.insert(accounts).values({
      tenantId,
      userId: only.id,
      providerId: ENTRA_PROVIDER_ID,
      accountId: accountKey,
    });
    return only.id;
  });
}

export function entraPlugin(options: EntraOptions) {
  const authority = options.authority ?? DEFAULT_AUTHORITY;

  /** Anbieter für den Betrieb; `null`, wenn das Secret nicht zu entschlüsseln ist (falscher Schlüssel). */
  const providerFor = (cfg: EntraConfig) => {
    if (!options.encryptionKey) return null;
    let clientSecret: string;
    try {
      clientSecret = decryptSecret(cfg.clientSecretEnc, options.encryptionKey, cfg.tenantId);
    } catch {
      console.error("Entra: Client-Secret nicht entschlüsselbar (DATA_ENCRYPTION_KEY prüfen)");
      return null;
    }
    return microsoft({
      clientId: cfg.clientId,
      clientSecret,
      tenantId: cfg.directoryId,
      authority,
      disableDefaultScope: true,
      scope: SCOPES,
      disableProfilePhoto: true,
    });
  };

  const notAvailable = () =>
    new APIError("BAD_REQUEST", {
      code: "ENTRA_NOT_AVAILABLE",
      message: "Für diesen Betrieb ist keine Microsoft-Anmeldung eingerichtet.",
    });

  return {
    id: "malerhub-entra",
    endpoints: {
      entraStart: createAuthEndpoint(
        "/entra/start",
        { method: "POST", body: z.object({ tenantSlug: z.string().trim().min(1).max(100) }) },
        async (ctx) => {
          const cfg = options.encryptionKey
            ? await loadConfig(options.authDb, { slug: ctx.body.tenantSlug })
            : null;
          const provider = cfg && providerFor(cfg);
          if (!cfg || !provider) throw notAvailable();
          const nonce = generateRandomString(32);
          const { state, codeVerifier } = await generateState(ctx, {
            additionalData: { malerhubTenantId: cfg.tenantId },
            idTokenNonce: nonce,
          });
          const url = await createAuthorizationURL({
            id: "microsoft",
            options: provider.options,
            authorizationEndpoint: `${authority}/${cfg.directoryId}/oauth2/v2.0/authorize`,
            state,
            codeVerifier,
            scopes: SCOPES,
            redirectURI: `${ctx.context.baseURL}/entra/callback`,
            prompt: "select_account",
            nonce,
          });
          return ctx.json({ url: url.toString() });
        },
      ),
      entraCallback: createAuthEndpoint(
        "/entra/callback",
        {
          method: "GET",
          query: z.object({
            code: z.string().max(4000).optional(),
            state: z.string().max(500).optional(),
            error: z.string().max(200).optional(),
          }),
        },
        async (ctx) => {
          const loginUrl = new URL("/anmelden", ctx.context.baseURL);
          const fail = (reason: string) => {
            loginUrl.searchParams.set("fehler", reason);
            return ctx.redirect(loginUrl.toString());
          };
          // Prüft Cookie-Bindung und Ablauf; leitet bei Fehlern selbst weiter.
          const state = await parseState(ctx);
          if (ctx.query.error || !ctx.query.code) throw fail("microsoft");
          const tenantId = typeof state.malerhubTenantId === "string" ? state.malerhubTenantId : null;
          const cfg = tenantId ? await loadConfig(options.authDb, { tenantId }) : null;
          const provider = cfg && providerFor(cfg);
          if (!cfg || !provider) throw fail("microsoft");

          const tokens = await provider
            .validateAuthorizationCode({
              code: ctx.query.code,
              codeVerifier: state.codeVerifier,
              redirectURI: `${ctx.context.baseURL}/entra/callback`,
            })
            .catch(() => null);
          const idToken = tokens?.idToken;
          // Signatur, Aussteller (nur dieses Verzeichnis), Zielgruppe, Ablauf und Nonce.
          if (!idToken || !(await verifyProviderIdToken(provider, idToken, state.idTokenNonce, ctx))) {
            throw fail("microsoft");
          }
          const claims = decodeJwt(idToken);
          if (claims.tid !== cfg.directoryId || typeof claims.oid !== "string" || !claims.oid) {
            throw fail("microsoft");
          }
          // Gastkonten (anderes Heimatverzeichnis, `idp` ≠ Aussteller) bringen eine
          // fremd verwaltete E-Mail mit – keine Erstverknüpfung über die E-Mail.
          const guest = typeof claims.idp === "string" && claims.idp !== claims.iss;
          const mail = guest
            ? undefined
            : [claims.email, claims.preferred_username].find(
                (v): v is string => typeof v === "string" && v.includes("@"),
              );
          const userId = await resolveEntraUser(
            options.authDb,
            cfg.tenantId,
            `${cfg.directoryId}:${claims.oid}`,
            mail ?? null,
          );
          if (!userId) throw fail("kein-zugang");

          const session = await ctx.context.internalAdapter.createSession(userId);
          const user = session ? await ctx.context.internalAdapter.findUserById(userId) : null;
          if (!session || !user) throw fail("kein-zugang");
          await setSessionCookie(ctx, { session, user });
          throw ctx.redirect(new URL("/", ctx.context.baseURL).toString());
        },
      ),
    },
    rateLimit: [{ pathMatcher: (path: string) => path.startsWith("/entra/"), window: 60, max: 20 }],
  } satisfies BetterAuthPlugin;
}
