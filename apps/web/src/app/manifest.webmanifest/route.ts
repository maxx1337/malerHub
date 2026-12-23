import { z } from "zod";
import { toBrand } from "@/lib/brand";
import { brandManifest } from "@/lib/brand-meta";
import { hostTenantId, publicBranding } from "@/server/auth";

/**
 * Manifest je Betrieb, ohne Anmeldung (Chrome sendet keine Cookies): Betrieb aus `?b=<publicId>`,
 * sonst aus der eigenen Adresse, sonst MalerHub.
 */
export async function GET(request: Request) {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("b"));
  let row = id.success ? await publicBranding({ publicId: id.data }) : null;
  if (!row) {
    const tenantId = await hostTenantId(request.headers.get("host"));
    row = tenantId ? await publicBranding({ tenantId }) : null;
  }
  return Response.json(brandManifest(toBrand(row)), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
  });
}
