"use server";
import { ForbiddenError, type Permission } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  approveInput,
  driverInput,
  MODULE_ID,
  rejectInput,
  settingsInput,
} from "@/modules/license-check/domain";
import {
  approveCheck,
  purgeDiscardedPhotos,
  type Result,
  rejectCheck,
  removeDriver,
  saveDriver,
  saveSettings,
} from "@/modules/license-check/service";
import { db } from "@/server/db";
import { triggerLicenseCheckRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { requireModule } from "@/server/modules";
import { requirePermission } from "@/server/session";
import { fileStorage } from "@/server/storage";

export type ActionState = Result | null;

const NO_PERMISSION = { ok: false, message: "Dafür haben Sie keine Berechtigung." } as const;
const INVALID = { ok: false, message: "Bitte die Angaben prüfen." } as const;

async function guard(permission: Permission): Promise<TenantContext | null> {
  try {
    const { ctx } = await requirePermission(permission);
    await requireModule(ctx, MODULE_ID);
    return ctx;
  } catch (e) {
    if (e instanceof ForbiddenError) return null;
    throw e;
  }
}

/** Fotos nach dem Commit löschen; Fehler holt der Job nach. */
async function purge(ctx: TenantContext, keys: string[]) {
  if (keys.length > 0) await purgeDiscardedPhotos(db(), ctx, fileStorage(), keys);
}

/** Seiten neu rendern und alle offenen Seiten des Betriebs live aktualisieren. */
function changed(ctx: TenantContext) {
  revalidatePath("/fuehrerschein", "layout");
  publishAfterResponse(ctx.tenantId, "license-check");
}

export async function saveDriverAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await guard("license.manage");
  if (!ctx) return NO_PERMISSION;
  const parsed = driverInput.safeParse({
    userId: form.get("userId"),
    requiredClasses: form.getAll("requiredClasses"),
  });
  if (!parsed.success) return { ok: false, message: "Bitte Person und mindestens eine Klasse wählen." };
  const result = await saveDriver(db(), ctx, parsed.data);
  if (result.ok) {
    changed(ctx);
    await triggerLicenseCheckRun();
  }
  return result;
}

export async function removeDriverAction(userId: string): Promise<ActionState> {
  const ctx = await guard("license.manage");
  if (!ctx) return NO_PERMISSION;
  const result = await removeDriver(db(), ctx, userId);
  if (!result.ok) return result;
  await purge(ctx, result.data.discardedKeys);
  changed(ctx);
  return { ok: true, data: undefined };
}

export async function saveSettingsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await guard("license.manage");
  if (!ctx) return NO_PERMISSION;
  const parsed = settingsInput.safeParse({
    responsibleUserId: form.get("responsibleUserId") || null,
    intervalMonths: form.get("intervalMonths"),
  });
  if (!parsed.success) return INVALID;
  const result = await saveSettings(db(), ctx, parsed.data);
  if (result.ok) changed(ctx);
  return result;
}

export async function approveAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await guard("license.review");
  if (!ctx) return NO_PERMISSION;
  const parsed = approveInput.safeParse({
    checkId: form.get("checkId"),
    licenseClasses: form.getAll("licenseClasses"),
    licenseExpiresOn: form.get("unlimited") === "on" ? null : form.get("licenseExpiresOn") || undefined,
    checkedOn: form.get("checkedOn"),
  });
  if (!parsed.success) {
    return { ok: false, message: "Bitte Klassen, Ablaufdatum (oder „unbefristet“) und Prüfdatum angeben." };
  }
  const result = await approveCheck(db(), ctx, parsed.data);
  if (!result.ok) return result;
  await purge(ctx, result.data.discardedKeys);
  changed(ctx);
  redirect("/fuehrerschein?geprueft=1");
}

export async function rejectAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await guard("license.review");
  if (!ctx) return NO_PERMISSION;
  const sides = form.getAll("sides");
  if (sides.length === 0)
    return { ok: false, message: "Bitte wählen Sie, welche Seite neu fotografiert wird." };
  const parsed = rejectInput.safeParse({ checkId: form.get("checkId"), reason: form.get("reason"), sides });
  if (!parsed.success) return { ok: false, message: "Bitte eine Nachricht angeben (mind. 3 Zeichen)." };
  const result = await rejectCheck(db(), ctx, parsed.data);
  if (!result.ok) return result;
  await purge(ctx, result.data.discardedKeys);
  changed(ctx);
  await triggerLicenseCheckRun();
  redirect("/fuehrerschein?abgelehnt=1");
}
