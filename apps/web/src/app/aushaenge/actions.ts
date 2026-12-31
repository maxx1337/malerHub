"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { fieldsToInput, MODULE_ID, type PhotoVariant, photoPath } from "@/modules/announcements/domain";
import { deleteFiles } from "@/modules/announcements/files";
import {
  announcementPhotoKey,
  createAnnouncement,
  deleteAnnouncement,
  updateAnnouncement,
} from "@/modules/announcements/service";
import { db } from "@/server/db";
import { triggerAnnouncementsRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { requireModule } from "@/server/modules";
import { permittedContext, requireUser } from "@/server/session";
import { fileStorage, signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export type FormState = { ok: false; message: string } | null;

const NO_PERMISSION: FormState = { ok: false, message: "Dafür haben Sie keine Berechtigung." };

const fromForm = (form: FormData) =>
  fieldsToInput((name) => {
    const value = form.get(name);
    return typeof value === "string" ? value : undefined;
  });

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
  const result = await updateAnnouncement(db(), ctx, id, fromForm(form), {
    revision: Number(form.get("revision")),
    // Ein neues Bild kommt über `/api/aushaenge/<id>`.
    photo: { action: form.get("photo") === "remove" ? "remove" : "keep" },
    reannounce: form.get("reannounce") === "on",
  });
  if (!result.ok) return result;
  await deleteFiles(fileStorage(), result.data.removedFiles);
  if (form.get("reannounce") === "on") await triggerAnnouncementsRun();
  publishAfterResponse(ctx.tenantId, "announcements");
  revalidatePath("/aushaenge");
  redirect("/aushaenge");
}

export async function deleteAnnouncementAction(id: string): Promise<FormState> {
  const ctx = await editor();
  if (!ctx || !z.uuid().safeParse(id).success) return NO_PERMISSION;
  const result = await deleteAnnouncement(db(), ctx, id);
  if (!result.ok) return result;
  await deleteFiles(fileStorage(), result.data.removedFiles);
  publishAfterResponse(ctx.tenantId, "announcements");
  revalidatePath("/aushaenge");
  redirect("/aushaenge");
}

/** Frisch signierte Adresse eines Bildes (große Ansicht, erneutes Laden). `null`: nicht mehr verfügbar. */
export async function photoUrlAction(photoId: string, variant: PhotoVariant): Promise<string | null> {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const valid = z.object({ photoId: z.uuid(), variant: z.enum(["photo", "thumb"]) });
  const input = valid.safeParse({ photoId, variant });
  if (!input.success) return null;
  if (!(await announcementPhotoKey(db(), ctx, input.data.photoId, input.data.variant))) return null;
  return signPath(signedUrlKey(), photoPath(input.data.photoId, input.data.variant));
}
