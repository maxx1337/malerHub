import "server-only";
import { authorize, can, type Permission, tenantContextFromSession } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { authForHost } from "./auth";
import { db } from "./db";

export interface CurrentUser {
  ctx: TenantContext;
  displayName: string;
  /** Diese Anmeldung (für „Mein Konto“: andere Geräte abmelden). */
  sessionId: string;
}

/** Sitzung → TenantContext (einmal pro Anfrage). `null` ohne gültige Anmeldung. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // headers() zuerst: macht die Seite dynamisch, bevor authForHost() die Server-Env liest (sonst Build ohne Env unmöglich).
  const requestHeaders = await headers();
  const hostAuth = await authForHost(requestHeaders.get("host"));
  if (!hostAuth) return null;
  const session = await hostAuth.auth.api.getSession({ headers: requestHeaders });
  const ctx = await tenantContextFromSession(db(), session);
  if (!ctx || !session) return null;
  // Eigene Adresse eines Betriebs: nur dessen Personen (ADR 0022).
  if (hostAuth.tenantId !== undefined && hostAuth.tenantId !== ctx.tenantId) return null;
  return { ctx, displayName: session.user.name, sessionId: session.session.id };
});

/** Für Seiten und Server Actions: ohne Anmeldung zur Anmeldeseite. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/anmelden");
  return user;
}

/** Anmeldung + Berechtigung prüfen (zentrale App-Autorisierung, zusätzlich zu RLS). */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await requireUser();
  authorize(user.ctx, permission);
  return user;
}

/**
 * Für Server Actions: wie `requirePermission`, aber fehlendes Recht als `null` statt Fehler,
 * damit die Oberfläche eine freundliche Meldung zeigt. Ohne Anmeldung weiter zur Anmeldeseite.
 */
export async function permittedContext(permission: Permission): Promise<TenantContext | null> {
  const { ctx } = await requireUser();
  return can(ctx, permission) ? ctx : null;
}
