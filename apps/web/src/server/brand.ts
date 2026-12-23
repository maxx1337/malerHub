import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { type Brand, toBrand } from "@/lib/brand";
import { hostTenantId, publicBranding } from "./auth";
import { getCurrentUser } from "./session";

/**
 * Erscheinungsbild der aktuellen Anfrage: Betrieb der angemeldeten Person, sonst der eigenen Adresse,
 * sonst MalerHub. Einmal pro Anfrage.
 */
export const currentBrand = cache(async (): Promise<Brand> => {
  const user = await getCurrentUser();
  const tenantId = user?.ctx.tenantId ?? (await hostTenantId((await headers()).get("host")));
  return toBrand(tenantId ? await publicBranding({ tenantId }) : null);
});
