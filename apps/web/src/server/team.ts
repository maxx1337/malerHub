import { assignableRoles, authorize, can, createInvitation } from "@malerhub/auth";
import {
  type AppDatabase,
  accounts,
  invitations,
  licenseChecks,
  passkeys,
  type RoleKey,
  roles,
  sessions,
  type TenantContext,
  type TenantTx,
  tenantAppUrl,
  trainingRecords,
  trainingTalks,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import type { Outcome } from "@/lib/result";

/**
 * Team verwalten: Rolle ändern, sperren/entsperren, löschen. Zusätzlich zu RLS gilt:
 * niemand ändert sich selbst, Büro nie Admins, mindestens ein aktiver Admin bleibt.
 */

export type Result = Outcome;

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

export interface TeamMember {
  id: string;
  displayName: string;
  roleKey: string;
  roleLabel: string;
  status: "active" | "disabled";
  /** Passkey eingerichtet; nur mit Recht `invitations.create` bekannt, sonst immer `false`. */
  hasLogin: boolean;
}

/** Personen des eigenen Betriebs und alle Rollen (Admin, Büro, Geschäftsführung). */
export async function listTeam(
  db: AppDatabase,
  ctx: TenantContext,
): Promise<{ members: TeamMember[]; roles: { key: string; label: string }[] }> {
  authorize(ctx, "users.view");
  const withLogins = can(ctx, "invitations.create");
  return db.withTenant(ctx, async (tx) => {
    const members = await tx
      .select({
        id: users.id,
        displayName: users.displayName,
        roleKey: users.roleKey,
        roleLabel: roles.label,
        status: users.status,
      })
      .from(users)
      .innerJoin(roles, eq(roles.key, users.roleKey))
      .orderBy(asc(roles.sortOrder), asc(users.displayName));
    // Nur „eingerichtet ja/nein“: Admin/Büro sehen Passkeys per RLS, Geschäftsführung nicht.
    const withPasskey = withLogins
      ? await tx.select({ userId: passkeys.userId, n: count() }).from(passkeys).groupBy(passkeys.userId)
      : [];
    const roleList = await tx
      .select({ key: roles.key, label: roles.label })
      .from(roles)
      .orderBy(asc(roles.sortOrder));
    const setUp = new Set(withPasskey.map((r) => r.userId));
    return {
      members: members.map((m) => ({
        ...m,
        status: m.status as TeamMember["status"],
        hasLogin: setUp.has(m.id),
      })),
      roles: roleList,
    };
  });
}

export type CreateUserResult = { ok: true } | { ok: false; message: string; field?: "roleKey" | "email" };

/** Eindeutigkeit verletzt (Postgres 23505)? Drizzle verpackt den Datenbankfehler in `cause`. */
function isUniqueViolation(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ("code" in e && e.code === "23505") return true;
  }
  return false;
}

/** Person anlegen (Admin/Büro; Büro nie mit Admin-Rolle). Eingaben sind bereits geprüft. */
export async function createUser(
  db: AppDatabase,
  ctx: TenantContext,
  input: { displayName: string; roleKey: RoleKey; email: string | null },
): Promise<CreateUserResult> {
  authorize(ctx, "users.create");
  if (!assignableRoles(ctx).includes(input.roleKey)) {
    return { ok: false, message: "Diese Rolle dürfen Sie nicht vergeben.", field: "roleKey" };
  }
  try {
    await db.withTenant(ctx, async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({ tenantId: ctx.tenantId, ...input })
        .returning({ id: users.id });
      await writeAudit(tx, { action: "create", entityType: "user", entityId: row?.id });
    });
  } catch (error) {
    // Einzige Eindeutigkeit, die eine Eingabe verletzen kann: E-Mail je Betrieb.
    if (!isUniqueViolation(error)) throw error;
    return { ok: false, message: "Diese E-Mail-Adresse ist schon vergeben.", field: "email" };
  }
  return OK;
}

/** Aktive Person, die der Handelnde verwalten darf (gleicher Betrieb per RLS, Büro nie Admins)? */
async function activeManageable(tx: TenantTx, ctx: TenantContext, userId: string): Promise<boolean> {
  return (await manageableTarget(tx, ctx, userId))?.status === "active";
}

/**
 * Neuer Einladungslink für eine aktive Person (ersetzt offene Links). Gibt Token und Adresse des
 * Betriebs zurück (eigene Domain, sonst `appUrl`); `null`, wenn die Person nicht verwaltet werden darf.
 */
export async function createInvite(
  db: AppDatabase,
  ctx: TenantContext,
  userId: string,
  appUrl: string,
): Promise<{ token: string; expiresAt: Date; baseUrl: string } | null> {
  authorize(ctx, "invitations.create");
  return db.withTenant(ctx, async (tx) => {
    if (!(await activeManageable(tx, ctx, userId))) return null;
    const { token, expiresAt } = await createInvitation(tx, {
      tenantId: ctx.tenantId,
      userId,
      createdBy: ctx.userId,
    });
    return { token, expiresAt, baseUrl: await tenantAppUrl(tx, ctx.tenantId, appUrl) };
  });
}

/**
 * Handy verloren/gewechselt: Passkeys, Sitzungen, offene Einladungslinks und Microsoft-Verknüpfung
 * der Person entfernen. Audit nur mit Anzahlen.
 */
export async function resetLogin(db: AppDatabase, ctx: TenantContext, userId: string): Promise<Result> {
  authorize(ctx, "invitations.create");
  const ofUser = <T extends typeof passkeys | typeof sessions | typeof invitations | typeof accounts>(t: T) =>
    and(eq(t.tenantId, ctx.tenantId), eq(t.userId, userId));
  return db.withTenant(ctx, async (tx) => {
    if (!(await activeManageable(tx, ctx, userId))) return NOT_ALLOWED;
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
    return OK;
  });
}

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
    const [record] = await tx
      .select({ id: trainingRecords.id })
      .from(trainingRecords)
      .where(eq(trainingRecords.userId, userId))
      .limit(1);
    const [talk] = await tx
      .select({ id: trainingTalks.id })
      .from(trainingTalks)
      .where(eq(trainingTalks.userId, userId))
      .limit(1);
    if (record || talk) {
      return fail(
        "Nachweise der Unterweisungen müssen noch aufbewahrt werden. Die Person bleibt bis Fristende gesperrt.",
      );
    }
    const deleted = await tx.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
    if (deleted.length === 0) return NOT_ALLOWED;
    await writeAudit(tx, { action: "delete", entityType: "user", entityId: userId });
    return OK;
  });
}
