import { type AppDatabase, ROLE_KEYS, type RoleKey, type TenantContext, tenants, users } from "@malerhub/db";
import { eq, sql } from "drizzle-orm";

export interface SessionUser {
  id: string;
  tenantId: string;
  roleKey: string;
  status: string;
}

const isRoleKey = (v: string): v is RoleKey => (ROLE_KEYS as readonly string[]).includes(v);

/**
 * Sitzung → TenantContext für `withTenant`. Prüft zusätzlich unter RLS, dass
 * Person und Betrieb aktiv sind. Liefert `null`, wenn kein Zugriff besteht.
 */
export async function tenantContextFromSession(
  appDb: AppDatabase,
  session: { user: SessionUser } | null | undefined,
): Promise<TenantContext | null> {
  const user = session?.user;
  if (user?.status !== "active" || !isRoleKey(user.roleKey)) return null;
  const ctx: TenantContext = { tenantId: user.tenantId, userId: user.id, role: user.roleKey };
  const rows = await appDb.withTenant(ctx, (tx) =>
    tx
      .select({
        status: users.status,
        roleKey: users.roleKey,
        tenantStatus: tenants.status,
        // Freigeschaltete Rechte (ADR 0031), von der Datenbank unter RLS berechnet.
        grants: sql<string[]>`app_permission_grants()`,
      })
      .from(users)
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(eq(users.id, user.id))
      .limit(1),
  );
  const row = rows[0];
  if (row?.status !== "active" || row.tenantStatus !== "active" || row.roleKey !== user.roleKey) {
    return null;
  }
  return row.grants.length > 0 ? { ...ctx, grants: row.grants } : ctx;
}
