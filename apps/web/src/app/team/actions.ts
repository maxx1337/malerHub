"use server";
import {
  assignableRoles,
  createInvitation,
  ForbiddenError,
  inviteUrl,
  type Permission,
} from "@malerhub/auth";
import {
  accounts,
  invitations,
  passkeys,
  ROLE_KEYS,
  type RoleKey,
  sessions,
  type TenantContext,
  type TenantTx,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import * as z from "zod";
import { db } from "@/server/db";
import { serverEnv } from "@/server/env";
import { requirePermission } from "@/server/session";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

const uuid = z.uuid();
const NO_PERMISSION = { ok: false, message: "Dafür haben Sie keine Berechtigung." } as const;

/** Anmeldung + Recht prüfen; fehlendes Recht als freundliche Meldung statt Fehlerseite. */
async function guard(permission: Permission): Promise<TenantContext | null> {
  try {
    return (await requirePermission(permission)).ctx;
  } catch (e) {
    if (e instanceof ForbiddenError) return null;
    throw e; // z. B. Weiterleitung zur Anmeldung
  }
}

/** Darf der Handelnde diese Person verwalten (gleicher Betrieb per RLS, Büro nie Admins)? */
async function mayManage(tx: TenantTx, ctx: TenantContext, userId: string): Promise<boolean> {
  const [target] = await tx
    .select({ roleKey: users.roleKey, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  return !!target && target.status === "active" && assignableRoles(ctx).includes(target.roleKey as RoleKey);
}

const createUserSchema = z.object({
  displayName: z.string().trim().min(2).max(100),
  roleKey: z.enum(ROLE_KEYS),
  email: z
    .union([z.literal(""), z.email().max(200)])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
});

/** Person anlegen (Admin/Büro; Büro nie mit Admin-Rolle). */
export async function createUserAction(_prev: unknown, form: FormData): Promise<ActionResult> {
  const ctx = await guard("users.create");
  if (!ctx) return NO_PERMISSION;
  const parsed = createUserSchema.safeParse({
    displayName: form.get("displayName"),
    roleKey: form.get("roleKey"),
    email: form.get("email") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Bitte Name (mind. 2 Zeichen) und Rolle prüfen." };
  if (!assignableRoles(ctx).includes(parsed.data.roleKey)) {
    return { ok: false, message: "Diese Rolle dürfen Sie nicht vergeben." };
  }
  try {
    await db().withTenant(ctx, async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({ tenantId: ctx.tenantId, ...parsed.data })
        .returning({ id: users.id });
      await writeAudit(tx, { action: "create", entityType: "user", entityId: row?.id });
    });
  } catch {
    // Keine Details nach außen (könnten Personendaten enthalten).
    return { ok: false, message: "Konnte nicht gespeichert werden. Ist die E-Mail schon vergeben?" };
  }
  revalidatePath("/team");
  return { ok: true, data: undefined };
}

export interface InviteResult {
  url: string;
  qrSvg: string;
  expiresAt: string;
}

/** Einladungslink + QR-Code erzeugen. Der Link wird nur jetzt angezeigt. */
export async function createInviteAction(userId: string): Promise<ActionResult<InviteResult>> {
  const ctx = await guard("invitations.create");
  if (!ctx) return NO_PERMISSION;
  if (!uuid.safeParse(userId).success) return { ok: false, message: "Ungültige Person." };
  try {
    const created = await db().withTenant(ctx, async (tx) =>
      (await mayManage(tx, ctx, userId))
        ? createInvitation(tx, { tenantId: ctx.tenantId, userId, createdBy: ctx.userId })
        : null,
    );
    if (!created) return { ok: false, message: "Für diese Person können Sie keinen Link erstellen." };
    const url = inviteUrl(serverEnv().APP_URL, created.token);
    const qrSvg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
    return { ok: true, data: { url, qrSvg, expiresAt: created.expiresAt.toISOString() } };
  } catch {
    return { ok: false, message: "Für diese Person können Sie keinen Link erstellen." };
  }
}

/**
 * Handy verloren/gewechselt: Passkeys, Sitzungen, offene Einladungslinks und
 * Microsoft-Verknüpfung der Person entfernen.
 */
export async function resetLoginAction(userId: string): Promise<ActionResult> {
  const ctx = await guard("invitations.create");
  if (!ctx) return NO_PERMISSION;
  if (!uuid.safeParse(userId).success) return { ok: false, message: "Ungültige Person." };
  const ofUser = <T extends typeof passkeys | typeof sessions | typeof invitations | typeof accounts>(t: T) =>
    and(eq(t.tenantId, ctx.tenantId), eq(t.userId, userId));
  try {
    const done = await db().withTenant(ctx, async (tx) => {
      if (!(await mayManage(tx, ctx, userId))) return false;
      const p = await tx.delete(passkeys).where(ofUser(passkeys)).returning({ id: passkeys.id });
      const s = await tx.delete(sessions).where(ofUser(sessions)).returning({ id: sessions.id });
      const a = await tx.delete(accounts).where(ofUser(accounts)).returning({ id: accounts.id });
      const i = await tx
        .delete(invitations)
        .where(and(ofUser(invitations), isNull(invitations.usedAt)))
        .returning({ id: invitations.id });
      await writeAudit(tx, {
        action: "delete",
        entityType: "login",
        entityId: userId,
        details: { passkeys: p.length, sessions: s.length, invitations: i.length, accounts: a.length },
      });
      return true;
    });
    if (!done) return { ok: false, message: "Für diese Person nicht möglich." };
  } catch {
    return { ok: false, message: "Das hat nicht geklappt. Bitte erneut versuchen." };
  }
  revalidatePath("/team");
  return { ok: true, data: undefined };
}
