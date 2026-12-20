"use server";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/server/db";
import { saveRoleGrants, saveUserGrants } from "@/server/rights";
import { permittedContext } from "@/server/session";

export type GrantsState = { ok: boolean; message?: string } | null;

const NO_PERMISSION: GrantsState = { ok: false, message: "Dafür haben Sie keine Berechtigung." };

const selected = (form: FormData) => form.getAll("permission").map(String);

export async function saveRoleGrantsAction(
  role: string,
  _: GrantsState,
  form: FormData,
): Promise<GrantsState> {
  const ctx = await permittedContext("permissions.manage");
  if (!ctx) return NO_PERMISSION;
  const result = await saveRoleGrants(db(), ctx, role, selected(form));
  if (result.ok) revalidatePath("/verwaltung/rechte");
  return result;
}

export async function saveUserGrantsAction(
  userId: string,
  _: GrantsState,
  form: FormData,
): Promise<GrantsState> {
  const ctx = await permittedContext("permissions.manage");
  if (!ctx || !z.uuid().safeParse(userId).success) return NO_PERMISSION;
  const result = await saveUserGrants(db(), ctx, userId, selected(form));
  if (result.ok) revalidatePath("/verwaltung/rechte");
  return result;
}
