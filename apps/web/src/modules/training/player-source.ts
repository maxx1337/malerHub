import "server-only";
import type { TenantContext } from "@malerhub/db";
import { signedUrlKey } from "@/server/storage";
import { PACKAGE_PATH } from "./domain";
import { packageAccess } from "./packages";

/** Startadresse eines Lernpakets mit befristetem Schlüssel. Nur aus geprüften Seiten aufrufen. */
export const packageSource = (
  ctx: Pick<TenantContext, "tenantId">,
  pkg: { id: string; launchPath: string },
): string => `${PACKAGE_PATH}/${packageAccess(signedUrlKey(), ctx.tenantId, pkg.id)}/${pkg.launchPath}`;
