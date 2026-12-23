import "server-only";
import { type Auth, createAuth, findPublicBranding, findVerifiedDomain } from "@malerhub/auth";
import { customDomainUrl } from "@malerhub/shared/custom-domain";
import { authDb } from "./db";
import { serverEnv } from "./env";

/** Anmeldung für einen Host: Standard-Adresse (APP_URL) oder eigene Adresse eines Betriebs (ADR 0022). */
export interface HostAuth {
  auth: Auth;
  /** Nur auf einer eigenen Adresse: der Betrieb, dem sie gehört. */
  tenantId?: string;
}

/** Host → Betrieb wird kurz zwischengespeichert (auch „unbekannt“), Entfernen wirkt nach spätestens 1 min. */
const LOOKUP_CACHE_MS = 60_000;

const globalForAuth = globalThis as unknown as {
  __malerhubAuth?: Auth;
  /** Host-Header → Betrieb (oder `null`); begrenzt, da Host-Header beliebig sein können. */
  __malerhubDomainLookups?: Map<string, { tenantId: string | null; expires: number }>;
  /** Eine Instanz je bestätigter Domain (bleibt, damit Rate Limits nicht zurückgesetzt werden). */
  __malerhubDomainAuth?: Map<string, HostAuth>;
};

function defaultAuth(): Auth {
  const env = serverEnv();
  globalForAuth.__malerhubAuth ??= createAuth({
    authDb: authDb(),
    baseUrl: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    production: env.NODE_ENV === "production",
    entra: { encryptionKey: env.DATA_ENCRYPTION_KEY },
  });
  return globalForAuth.__malerhubAuth;
}

/** Host-Header vereinheitlichen: klein, ohne Punkt am Ende und ohne Standard-Port. */
function normalizeHost(hostHeader: string | null): string {
  return (hostHeader ?? "")
    .toLowerCase()
    .replace(/:(80|443)$/, "")
    .replace(/\.(?=:\d+$|$)/, "");
}

async function lookupTenant(host: string): Promise<string | null> {
  globalForAuth.__malerhubDomainLookups ??= new Map();
  const lookups = globalForAuth.__malerhubDomainLookups;
  const hit = lookups.get(host);
  if (hit && hit.expires > Date.now()) return hit.tenantId;
  if (lookups.size > 1000) lookups.clear();
  const domain = await findVerifiedDomain(authDb(), host.replace(/:\d+$/, ""));
  const tenantId = domain?.tenantId ?? null;
  lookups.set(host, { tenantId, expires: Date.now() + LOOKUP_CACHE_MS });
  return tenantId;
}

/**
 * Eigene Anmeldung je bestätigter Domain: Passkeys (RP-ID) und Cookies gelten nur dort.
 * Ein Port im Host (nur lokal/E2E; Caddy leitet ohne weiter) bleibt in der Adresse.
 */
async function domainAuth(host: string): Promise<HostAuth | null> {
  const tenantId = await lookupTenant(host);
  if (!tenantId) return null;
  globalForAuth.__malerhubDomainAuth ??= new Map();
  const instances = globalForAuth.__malerhubDomainAuth;
  const existing = instances.get(host);
  if (existing?.tenantId === tenantId) return existing;
  const env = serverEnv();
  const created: HostAuth = {
    tenantId,
    auth: createAuth({
      authDb: authDb(),
      baseUrl: customDomainUrl(env.APP_URL, host),
      tenantId,
      secret: env.BETTER_AUTH_SECRET,
      production: env.NODE_ENV === "production",
      entra: { encryptionKey: env.DATA_ENCRYPTION_KEY },
    }),
  };
  instances.set(host, created);
  return created;
}

/**
 * Better-Auth-Instanz für den Host der Anfrage (ADR 0014, 0022); `null` für fremde Hosts.
 * Caddy stellt nur für APP_URL, OPERATOR_URL und bestätigte Domains Zertifikate aus.
 */
export async function authForHost(hostHeader: string | null): Promise<HostAuth | null> {
  const host = normalizeHost(hostHeader);
  if (host === normalizeHost(new URL(serverEnv().APP_URL).host)) return { auth: defaultAuth() };
  return domainAuth(host);
}

/** Für die TLS-Freigabe (Caddy on-demand): ist `host` eine bestätigte eigene Adresse? Ohne Cache. */
export async function isVerifiedDomain(host: string): Promise<boolean> {
  return (await findVerifiedDomain(authDb(), host)) !== null;
}

/** Öffentliches Erscheinungsbild ohne Anmeldung (eigene Adresse, Manifest, Icons). */
export function publicBranding(by: { tenantId: string } | { publicId: string }) {
  return findPublicBranding(authDb(), by);
}

/** Betrieb der eigenen Adresse; `null` auf der gemeinsamen Adresse oder einem fremden Host. */
export async function hostTenantId(hostHeader: string | null): Promise<string | null> {
  return (await authForHost(hostHeader))?.tenantId ?? null;
}
