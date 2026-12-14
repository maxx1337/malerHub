import { assignableRoles, authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  invitations,
  licenseChecks,
  type RoleKey,
  sessions,
  type TenantContext,
  type TenantTx,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, eq, isNull, sql } from "drizzle-orm";

/**
 * Team verwalten: Rolle ändern, sperren/entsperren, löschen. Zusätzlich zu RLS gilt:
 * niemand ändert sich selbst, Büro nie Admins, mindestens ein aktiver Admin bleibt.
 */

export type Result = { ok: true } | { ok: false; message: string };

const fail = (message: string): Result => ({ ok: false, message });
const OK: Result = { ok: true };
const NOT_ALLOWED = fail("Für diese Person nicht möglich.");
const NOT_SELF = fail("Das geht nicht bei Ihnen selbst.");
const LAST_ADMIN = fail("Mindestens eine Person muss Admin bleiben.");

interface Target {
  roleKey: RoleKey;
  status: "active" | "disabled";
}

/** Person im eigenen Betrieb (RLS), die der Handelnde verwalten darf; sonst `null`. */
export async function manageableTarget(
  tx: TenantTx,
  ctx: TenantContext,
  userId: string,
): Promise<Target | null> {
  const [target] = await tx
    .select({ roleKey: users.roleKey, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  if (!target || !assignableRoles(ctx).includes(target.roleKey as RoleKey)) return null;
  return target as Target;
}

/**
 * Bleibt ohne `userId` noch ein aktiver Admin? Sperrt dazu die Admin-Zeilen, damit sich zwei Admins
 * nicht gleichzeitig gegenseitig herabstufen.
 */
async function anotherAdminRemains(tx: TenantTx, userId: string): Promise<boolean> {
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.roleKey, "admin"), eq(users.status, "active")))
    .for("update");
  return admins.some((a) => a.id !== userId);
}

const losesAdmin = (target: Target, next: { roleKey?: RoleKey; status?: Target["status"] }) =>
  target.roleKey === "admin" &&
  target.status === "active" &&
  ((next.roleKey !== undefined && next.roleKey !== "admin") || next.status === "disabled");

export async function changeRole(
  db: AppDatabase,
  ctx: TenantContext,
  userId: string,
  roleKey: RoleKey,
): Promise<Result> {
  authorize(ctx, "users.manage");
  if (userId === ctx.userId) return NOT_SELF;
  if (!assignableRoles(ctx).includes(roleKey)) return fail("Diese Rolle dürfen Sie nicht vergeben.");
  return db.withTenant(ctx, async (tx) => {
    const target = await manageableTarget(tx, ctx, userId);
    if (!target) return NOT_ALLOWED;
    if (target.roleKey === roleKey) return OK;
    if (losesAdmin(target, { roleKey }) && !(await anotherAdminRemains(tx, userId))) return LAST_ADMIN;
    // Die Sitzung prüft die Rolle bei jeder Anfrage gegen die Datenbank: wirkt sofort.
    await tx.update(users).set({ roleKey, updatedAt: sql`now()` }).where(eq(users.id, userId));
    await writeAudit(tx, {
      action: "update",
      entityType: "user",
      entityId: userId,
      details: { field: "role_key", from: target.roleKey, to: roleKey },
    });
    return OK;
  });
}

/** Sperren meldet auf allen Geräten ab und macht offene Einladungslinks ungültig; Passkeys bleiben fürs Entsperren. */
export async function setUserStatus(
  db: AppDatabase,
  ctx: TenantContext,
  userId: string,
  status: Target["status"],
): Promise<Result> {
  authorize(ctx, "users.manage");
  if (userId === ctx.userId) return NOT_SELF;
  return db.withTenant(ctx, async (tx) => {
    const target = await manageableTarget(tx, ctx, userId);
    if (!target) return NOT_ALLOWED;
    if (target.status === status) return OK;
    if (losesAdmin(target, { status }) && !(await anotherAdminRemains(tx, userId))) return LAST_ADMIN;
    await tx.update(users).set({ status, updatedAt: sql`now()` }).where(eq(users.id, userId));
    if (status === "disabled") {
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await tx.delete(invitations).where(and(eq(invitations.userId, userId), isNull(invitations.usedAt)));
    }
    await writeAudit(tx, {
      action: "update",
      entityType: "user",
      entityId: userId,
      details: { field: "status", to: status },
    });
    return OK;
  });
}

/**
 * Gesperrte Person endgültig löschen (nur Admin). Anmeldedaten, Push-Abos und Einladungen gehen per
 * Fremdschlüssel mit. Nicht möglich, solange Führerscheinkontrollen bestehen: Prüfnachweise haben
 * eine Aufbewahrungsfrist (docs/privacy.md), offene Kontrollen können noch Fotos haben.
 */
export async function deleteUser(db: AppDatabase, ctx: TenantContext, userId: string): Promise<Result> {
  authorize(ctx, "users.delete");
  if (userId === ctx.userId) return NOT_SELF;
  return db.withTenant(ctx, async (tx) => {
    const target = await manageableTarget(tx, ctx, userId);
    if (!target) return NOT_ALLOWED;
    if (target.status !== "disabled") return fail("Bitte die Person zuerst sperren.");
    const checks = await tx
      .select({ status: licenseChecks.status })
      .from(licenseChecks)
      .where(eq(licenseChecks.userId, userId));
    if (checks.some((c) => c.status === "open")) {
      return fail("Bitte die Person zuerst bei der Führerscheinkontrolle als Fahrer entfernen.");
    }
    if (checks.length > 0) {
      return fail(
        "Prüfnachweise der Führerscheinkontrolle müssen noch aufbewahrt werden. Die Person bleibt bis Fristende gesperrt.",
      );
    }
    const deleted = await tx.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
    if (deleted.length === 0) return NOT_ALLOWED;
    await writeAudit(tx, { action: "delete", entityType: "user", entityId: userId });
    return OK;
  });
}
