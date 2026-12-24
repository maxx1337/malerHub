"use server";
import { inviteUrl, type Permission } from "@malerhub/auth";
import { ROLE_KEYS, type TenantContext } from "@malerhub/db";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import * as z from "zod";
import { currentBrand } from "@/server/brand";
import { db } from "@/server/db";
import { setEmployeeLink } from "@/server/employee-links";
import { serverEnv } from "@/server/env";
import { permittedContext } from "@/server/session";
import {
  type CreateUserResult,
  changeRole,
  createInvite,
  createUser,
  deleteUser,
  type Result,
  resetLogin,
  setUserStatus,
} from "@/server/team";
import { CREATE_USER_ERRORS, type CreateUserFieldErrors } from "./create-user-fields";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

/** Ergebnis von „Person hinzufügen“: bei ungültigen Eingaben mit Text je Feld. */
export type CreateUserState =
  { ok: true; data: undefined } | { ok: false; message: string; fields?: CreateUserFieldErrors };

const uuid = z.uuid();
const NO_PERMISSION = { ok: false, message: "Dafür haben Sie keine Berechtigung." } as const;

const createUserSchema = z.object({
  displayName: z.string().trim().min(2).max(100),
  roleKey: z.enum(ROLE_KEYS),
  email: z
    .union([z.literal(""), z.email().max(200)])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
});

/** Person anlegen (Admin/Büro; Büro nie mit Admin-Rolle). */
export async function createUserAction(_prev: unknown, form: FormData): Promise<CreateUserState> {
  const ctx = await permittedContext("users.create");
  if (!ctx) return NO_PERMISSION;
  const parsed = createUserSchema.safeParse({
    displayName: form.get("displayName"),
    roleKey: form.get("roleKey"),
    email: form.get("email") ?? "",
  });
  if (!parsed.success) {
    const invalid = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    const fields: CreateUserFieldErrors = {};
    if (invalid.has("displayName")) fields.displayName = CREATE_USER_ERRORS.displayName;
    if (invalid.has("roleKey")) fields.roleKey = CREATE_USER_ERRORS.roleKey;
    if (invalid.has("email")) fields.email = CREATE_USER_ERRORS.email;
    return { ok: false, message: "Bitte die markierten Felder prüfen.", fields };
  }
  let result: CreateUserResult;
  try {
    result = await createUser(db(), ctx, parsed.data);
  } catch {
    // Keine Details nach außen (könnten Personendaten enthalten).
    return { ok: false, message: "Konnte nicht gespeichert werden. Bitte erneut versuchen." };
  }
  if (!result.ok) {
    return result.field ? { ...result, fields: { [result.field]: result.message } } : result;
  }
  revalidatePath("/team");
  return { ok: true, data: undefined };
}

export interface InviteResult {
  url: string;
  qrSvg: string;
  expiresAt: string;
  /** Name der App, wie er im geteilten Text steht. */
  appName: string;
}

/** Einladungslink + QR-Code erzeugen. Der Link wird nur jetzt angezeigt. */
export async function createInviteAction(userId: string): Promise<ActionResult<InviteResult>> {
  const ctx = await permittedContext("invitations.create");
  if (!ctx) return NO_PERMISSION;
  if (!uuid.safeParse(userId).success) return { ok: false, message: "Ungültige Person." };
  try {
    const created = await createInvite(db(), ctx, userId, serverEnv().APP_URL);
    if (!created) return { ok: false, message: "Für diese Person können Sie keinen Link erstellen." };
    const url = inviteUrl(created.baseUrl, created.token);
    const qrSvg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
    const appName = (await currentBrand()).name;
    return { ok: true, data: { url, qrSvg, expiresAt: created.expiresAt.toISOString(), appName } };
  } catch {
    return { ok: false, message: "Für diese Person können Sie keinen Link erstellen." };
  }
}

/**
 * Handy verloren/gewechselt: Passkeys, Sitzungen, offene Einladungslinks und
 * Microsoft-Verknüpfung der Person entfernen.
 */
export async function resetLoginAction(userId: string): Promise<ActionResult> {
  return managed("invitations.create", userId, (ctx) => resetLogin(db(), ctx, userId));
}

/** Ergebnis von team.ts als Action-Antwort; Seite neu laden bei Erfolg. */
async function managed(permission: Permission, userId: string, run: (ctx: TenantContext) => Promise<Result>) {
  const ctx = await permittedContext(permission);
  if (!ctx) return NO_PERMISSION;
  if (!uuid.safeParse(userId).success) return { ok: false, message: "Ungültige Person." } as const;
  let result: Result;
  try {
    result = await run(ctx);
  } catch {
    return { ok: false, message: "Das hat nicht geklappt. Bitte erneut versuchen." } as const;
  }
  if (!result.ok) return result;
  revalidatePath("/team");
  return { ok: true, data: undefined } as const;
}

const roleSchema = z.enum(ROLE_KEYS);

export async function changeRoleAction(userId: string, roleKey: string): Promise<ActionResult> {
  const role = roleSchema.safeParse(roleKey);
  if (!role.success) return { ok: false, message: "Ungültige Rolle." };
  return managed("users.manage", userId, (ctx) => changeRole(db(), ctx, userId, role.data));
}

export async function setStatusAction(userId: string, disabled: boolean): Promise<ActionResult> {
  return managed("users.manage", userId, (ctx) =>
    setUserStatus(db(), ctx, userId, disabled ? "disabled" : "active"),
  );
}

export async function deleteUserAction(userId: string): Promise<ActionResult> {
  return managed("users.delete", userId, (ctx) => deleteUser(db(), ctx, userId));
}

const employeeSchema = z.string().trim().min(1).max(64).nullable();

/** Person einem WinWorker-Mitarbeiter zuordnen (`null` = Zuordnung lösen). */
export async function setEmployeeLinkAction(
  userId: string,
  employeeExternalId: string | null,
): Promise<ActionResult> {
  const employee = employeeSchema.safeParse(employeeExternalId);
  if (!employee.success) return { ok: false, message: "Ungültiger Mitarbeiter." };
  return managed("users.manage", userId, (ctx) => setEmployeeLink(db(), ctx, userId, employee.data));
}
