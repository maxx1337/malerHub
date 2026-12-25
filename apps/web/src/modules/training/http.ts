import "server-only";
import { can, type Permission } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";
import { MODULE_ID } from "./domain";

/** Anmeldung, Modul und Recht für Adressen ohne Seite (PDF, Upload). Antwort statt Weiterleitung. */
export async function trainingAccess(permission?: Permission): Promise<TenantContext | Response> {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  if (!(await tenantModules(user.ctx)).includes(MODULE_ID)) return new Response(null, { status: 404 });
  if (permission && !can(user.ctx, permission)) return new Response(null, { status: 403 });
  return user.ctx;
}

export const pdfResponse = (pdf: Uint8Array, fileName: string) =>
  new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
