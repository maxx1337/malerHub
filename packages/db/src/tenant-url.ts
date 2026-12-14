import { customDomainUrl } from "@malerhub/shared/custom-domain";
import { and, eq, isNotNull } from "drizzle-orm";
import { tenantDomains } from "./schema";
import type { TenantTx } from "./types";

/**
 * Adresse der App für Links eines Betriebs (Einladungen, E-Mails): die bestätigte eigene
 * Adresse (ADR 0022), sonst `appUrl`. Passkeys gelten pro Domain – Links müssen dorthin zeigen,
 * wo die Person sich anmeldet. `tx` mit Kontext dieses Betriebs (app_user oder job_service).
 */
export async function tenantAppUrl(tx: TenantTx, tenantId: string, appUrl: string): Promise<string> {
  const [row] = await tx
    .select({ hostname: tenantDomains.hostname })
    .from(tenantDomains)
    .where(and(eq(tenantDomains.tenantId, tenantId), isNotNull(tenantDomains.verifiedAt)));
  return row ? customDomainUrl(appUrl, row.hostname) : new URL(appUrl).origin;
}
