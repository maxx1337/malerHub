import {
  type AppDatabase,
  passkeys,
  roles,
  sessions,
  type TenantContext,
  tenants,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, asc, eq, ne } from "drizzle-orm";

export interface AccountData {
  displayName: string;
  email: string | null;
  roleLabel: string;
  tenantName: string;
  /**
   * Anmeldungen dieser Person. Bewusst ohne Zeitpunkte: Die App darf sie nicht lesen (keine
   * Login-Auswertung, auch nicht durch Vorgesetzte); IP und Browser werden gar nicht gespeichert.
   */
  sessions: { id: string; current: boolean }[];
  passkeys: { id: string; name: string | null; synced: boolean; createdAt: Date | null }[];
}

/**
 * „Mein Konto“: was MalerHub über die angemeldete Person speichert (Auskunft, Art. 15 DSGVO, für den
 * Alltag). Nur eigene Zeilen, auch wenn Admin/Büro per RLS mehr sehen dürften.
 */
export async function myAccount(
  db: AppDatabase,
  ctx: TenantContext,
  currentSessionId: string,
): Promise<AccountData | null> {
  return db.withTenant(ctx, async (tx) => {
    const [me] = await tx
      .select({
        displayName: users.displayName,
        email: users.email,
        roleLabel: roles.label,
        tenantName: tenants.name,
      })
      .from(users)
      .innerJoin(roles, eq(roles.key, users.roleKey))
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(eq(users.id, ctx.userId));
    if (!me) return null;
    // Abgelaufene räumt der Aufräum-Job; bis dahin zählen sie mit (Zeitpunkte sind nicht lesbar).
    const mySessions = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, ctx.userId));
    const myPasskeys = await tx
      .select({
        id: passkeys.id,
        name: passkeys.name,
        backedUp: passkeys.backedUp,
        createdAt: passkeys.createdAt,
      })
      .from(passkeys)
      .where(eq(passkeys.userId, ctx.userId))
      .orderBy(asc(passkeys.createdAt));
    return {
      ...me,
      sessions: mySessions
        .map((s) => ({ id: s.id, current: s.id === currentSessionId }))
        .sort((a, b) => Number(b.current) - Number(a.current)),
      passkeys: myPasskeys.map((p) => ({
        id: p.id,
        name: p.name,
        synced: p.backedUp,
        createdAt: p.createdAt,
      })),
    };
  });
}

/** Alle anderen Anmeldungen dieser Person beenden (z. B. Handy verloren). Gibt die Anzahl zurück. */
export async function signOutOtherSessions(
  db: AppDatabase,
  ctx: TenantContext,
  currentSessionId: string,
): Promise<number> {
  return db.withTenant(ctx, async (tx) => {
    const removed = await tx
      .delete(sessions)
      .where(and(eq(sessions.userId, ctx.userId), ne(sessions.id, currentSessionId)))
      .returning({ id: sessions.id });
    if (removed.length > 0) {
      await writeAudit(tx, {
        action: "delete",
        entityType: "session",
        entityId: ctx.userId,
        details: { count: removed.length },
      });
    }
    return removed.length;
  });
}
