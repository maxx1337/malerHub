import { tenantBranding } from "@malerhub/db";
import type { AuthDatabase } from "@malerhub/db/auth";
import { eq } from "drizzle-orm";

/** Öffentlicher Teil des Erscheinungsbilds (ohne Kontaktdaten), lesbar ohne Anmeldung. */
const columns = {
  publicId: tenantBranding.publicId,
  displayName: tenantBranding.displayName,
  shortName: tenantBranding.shortName,
  iconBackground: tenantBranding.iconBackground,
  accentColor: tenantBranding.accentColor,
  iconVersion: tenantBranding.iconVersion,
  logoVersion: tenantBranding.logoVersion,
  logoWidth: tenantBranding.logoWidth,
  logoHeight: tenantBranding.logoHeight,
};

/** Für eigene Adressen (Betrieb aus dem Host) und öffentliche Icon-/Manifest-Adressen. */
export async function findPublicBranding(
  authDb: AuthDatabase,
  by: { tenantId: string } | { publicId: string },
) {
  const [row] = await authDb.withAuthService((tx) =>
    tx
      .select({ tenantId: tenantBranding.tenantId, ...columns })
      .from(tenantBranding)
      .where(
        "tenantId" in by
          ? eq(tenantBranding.tenantId, by.tenantId)
          : eq(tenantBranding.publicId, by.publicId),
      ),
  );
  return row ?? null;
}
