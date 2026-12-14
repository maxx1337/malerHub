import { tenantDomains } from "@malerhub/db";
import type { AuthDatabase } from "@malerhub/db/auth";
import { normalizeCustomDomain } from "@malerhub/shared/custom-domain";
import { and, eq, isNotNull } from "drizzle-orm";

/**
 * Betrieb zu einer bestätigten eigenen Adresse (ADR 0022); `null`, wenn unbekannt/unbestätigt.
 * Rolle auth_service (ohne Mandanten-Kontext): für Anmeldung pro Domain und TLS-Freigabe.
 */
export async function findVerifiedDomain(
  authDb: AuthDatabase,
  host: string,
): Promise<{ tenantId: string; hostname: string } | null> {
  const hostname = normalizeCustomDomain(host);
  if (!hostname) return null;
  const [row] = await authDb.withAuthService((tx) =>
    tx
      .select({ tenantId: tenantDomains.tenantId, hostname: tenantDomains.hostname })
      .from(tenantDomains)
      .where(and(eq(tenantDomains.hostname, hostname), isNotNull(tenantDomains.verifiedAt))),
  );
  return row ?? null;
}
