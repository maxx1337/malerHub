"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { MODULE_ID } from "@/modules/announcements/domain";
import { createAnnouncement, deleteAnnouncement, updateAnnouncement } from "@/modules/announcements/service";
import { db } from "@/server/db";
import { triggerAnnouncementsRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { requireModule } from "@/server/modules";
import { permittedContext } from "@/server/session";

export type FormState = { ok: false; message: string } | null;

const NO_PERMISSION: FormState = { ok: false, message: "Dafür haben Sie keine Berechtigung." };

function fromForm(form: FormData) {
  const expires = String(form.get("expiresOn") ?? "");
  return {
    title: String(form.get("title") ?? ""),
    body: String(form.get("body") ?? ""),
    pinned: form.get("pinned") === "on",
    expiresOn: expires === "" ? null : expires,
  };
}

async function editor() {
  const ctx = await permittedContext("announcements.manage");
  if (ctx) await requireModule(ctx, MODULE_ID);
  return ctx;
}

export async function createAnnouncementAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await editor();
  if (!ctx) return NO_PERMISSION;
  const result = await createAnnouncement(db(), ctx, fromForm(form));
  if (!result.ok) return result;
  await triggerAnnouncementsRun();
  publishAfterResponse(ctx.tenantId, "announcements");
  revalidatePath("/aushaenge");
  redirect("/aushaenge");
}

export async function updateAnnouncementAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await editor();
  if (!ctx || !z.uuid().safeParse(id).success) return NO_PERMISSION;
  const result = await updateAnnouncement(db(), ctx, id, fromForm(form));
  if (!result.ok) return result;
  publishAfterResponse(ctx.tenantId, "announcements");
  revalidatePath("/aushaenge");
  redirect("/aushaenge");
}

export async function deleteAnnouncementAction(id: string): Promise<FormState> {
  const ctx = await editor();
  if (!ctx || !z.uuid().safeParse(id).success) return NO_PERMISSION;
  const result = await deleteAnnouncement(db(), ctx, id);
  if (!result.ok) return result;
  publishAfterResponse(ctx.tenantId, "announcements");
  revalidatePath("/aushaenge");
  redirect("/aushaenge");
}
