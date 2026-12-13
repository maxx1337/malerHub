"use server";
import { assignableRoles, createInvitation, inviteUrl } from "@malerhub/auth";
import { passkeys, ROLE_KEYS, sessions, users, writeAudit } from "@malerhub/db";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import * as z from "zod";
import { db } from "@/server/db";
import { serverEnv } from "@/server/env";
import { requirePermission } from "@/server/session";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

const uuid = z.uuid();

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
  const { ctx } = await requirePermission("users.create");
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
  const { ctx } = await requirePermission("invitations.create");
  if (!uuid.safeParse(userId).success) return { ok: false, message: "Ungültige Person." };
  try {
    const created = await db().withTenant(ctx, (tx) =>
      createInvitation(tx, { tenantId: ctx.tenantId, userId, createdBy: ctx.userId }),
    );
    const url = inviteUrl(serverEnv().APP_URL, created.token);
    const qrSvg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
    return { ok: true, data: { url, qrSvg, expiresAt: created.expiresAt.toISOString() } };
  } catch {
    return { ok: false, message: "Für diese Person können Sie keinen Link erstellen." };
  }
}

/** Handy verloren/gewechselt: alle Passkeys und Sitzungen der Person entfernen. */
export async function resetLoginAction(userId: string): Promise<ActionResult> {
  const { ctx } = await requirePermission("invitations.create");
  if (!uuid.safeParse(userId).success) return { ok: false, message: "Ungültige Person." };
  const done = await db().withTenant(ctx, async (tx) => {
    const [target] = await tx.select({ roleKey: users.roleKey }).from(users).where(eq(users.id, userId));
    if (!target || !assignableRoles(ctx).includes(target.roleKey as (typeof ROLE_KEYS)[number])) return false;
    const p = await tx
      .delete(passkeys)
      .where(and(eq(passkeys.tenantId, ctx.tenantId), eq(passkeys.userId, userId)))
      .returning({ id: passkeys.id });
    const s = await tx
      .delete(sessions)
      .where(and(eq(sessions.tenantId, ctx.tenantId), eq(sessions.userId, userId)))
      .returning({ id: sessions.id });
    await writeAudit(tx, {
      action: "delete",
      entityType: "login",
      entityId: userId,
      details: { passkeys: p.length, sessions: s.length },
    });
    return true;
  });
  if (!done) return { ok: false, message: "Für diese Person nicht möglich." };
  revalidatePath("/team");
  return { ok: true, data: undefined };
}
