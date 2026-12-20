"use server";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { db } from "@/server/db";
import { reviewHeldRun } from "@/server/imports";
import { triggerWinworkerApply } from "@/server/jobs";
import { permittedContext } from "@/server/session";

export type ImportActionResult = { ok: true } | { ok: false; message: string };

const uuid = z.uuid();

/** Zurückgehaltenen Lauf übernehmen (`release`) oder verwerfen (`discard`). */
export async function reviewHeldRunAction(
  runId: string,
  decision: "release" | "discard",
): Promise<ImportActionResult> {
  const ctx = await permittedContext("imports.manage");
  if (!ctx) return { ok: false, message: "Dafür haben Sie keine Berechtigung." };
  if (!uuid.safeParse(runId).success) return { ok: false, message: "Ungültiger Import." };
  const done = await reviewHeldRun(db(), ctx, runId, decision);
  if (!done) return { ok: false, message: "Dieser Import wurde schon bearbeitet." };
  if (decision === "release") await triggerWinworkerApply();
  revalidatePath("/verwaltung/importe");
  return { ok: true };
}
