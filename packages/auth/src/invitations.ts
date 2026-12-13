import { invitations, type TenantTx, tenants, users, writeAudit } from "@malerhub/db";
import type { AuthDatabase, AuthTx } from "@malerhub/db/auth";
import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import { hashInviteToken, INVITE_TTL_MS, isWellFormedInviteToken, newInviteToken } from "./tokens";

export interface CreatedInvitation {
  id: string;
  /** Klartext-Token, nur jetzt verfügbar (für Link/QR). */
  token: string;
  expiresAt: Date;
}

/**
 * Erzeugt einen Einladungslink für eine Person im aktuellen Mandanten
 * (innerhalb von `withTenant`; RLS prüft Rolle und Mandant).
 * Ältere, noch offene Einladungen derselben Person werden ungültig; abgelaufene
 * offene Einladungen im Betrieb werden aufgeräumt. Benutzte bleiben als Nachweis.
 */
export async function createInvitation(
  tx: TenantTx,
  input: { tenantId: string; userId: string; createdBy: string },
  now = new Date(),
): Promise<CreatedInvitation> {
  await tx
    .delete(invitations)
    .where(
      and(
        eq(invitations.tenantId, input.tenantId),
        isNull(invitations.usedAt),
        or(eq(invitations.userId, input.userId), lt(invitations.expiresAt, now)),
      ),
    );
  const token = newInviteToken();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const [row] = await tx
    .insert(invitations)
    .values({
      tenantId: input.tenantId,
      userId: input.userId,
      createdBy: input.createdBy,
      tokenHash: hashInviteToken(token),
      expiresAt,
    })
    .returning({ id: invitations.id });
  if (!row) throw new Error("Einladung konnte nicht angelegt werden");
  await writeAudit(tx, {
    action: "create",
    entityType: "invitation",
    entityId: row.id,
    details: { userId: input.userId },
  });
  return { id: row.id, token, expiresAt };
}

export interface OpenInvitation {
  invitationId: string;
  tenantId: string;
  userId: string;
  displayName: string;
  roleKey: string;
}

const openInvitationWhere = (tokenHash: string, now: Date) =>
  and(eq(invitations.tokenHash, tokenHash), isNull(invitations.usedAt), gt(invitations.expiresAt, now));

/** Sucht eine gültige Einladung (vor der Anmeldung, Rolle auth_service). */
export async function findOpenInvitation(
  authDb: AuthDatabase,
  token: unknown,
  now = new Date(),
): Promise<OpenInvitation | null> {
  if (!isWellFormedInviteToken(token)) return null;
  const rows = await authDb.withAuthService((tx: AuthTx) =>
    tx
      .select({
        invitationId: invitations.id,
        tenantId: invitations.tenantId,
        userId: invitations.userId,
        displayName: users.displayName,
        roleKey: users.roleKey,
      })
      .from(invitations)
      .innerJoin(users, eq(users.id, invitations.userId))
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(
        and(
          openInvitationWhere(hashInviteToken(token), now),
          eq(users.status, "active"),
          eq(tenants.status, "active"),
        ),
      )
      .limit(1),
  );
  return rows[0] ?? null;
}

/**
 * Löst eine Einladung genau einmal ein (atomar). Liefert `null`, wenn sie
 * abgelaufen, schon benutzt oder für eine andere Person ist.
 */
export async function consumeInvitation(
  authDb: AuthDatabase,
  token: unknown,
  userId: string,
  now = new Date(),
): Promise<{ invitationId: string; tenantId: string } | null> {
  if (!isWellFormedInviteToken(token)) return null;
  const rows = await authDb.withAuthService((tx: AuthTx) =>
    tx
      .update(invitations)
      .set({ usedAt: now })
      .where(and(openInvitationWhere(hashInviteToken(token), now), eq(invitations.userId, userId)))
      .returning({ invitationId: invitations.id, tenantId: invitations.tenantId }),
  );
  return rows[0] ?? null;
}
