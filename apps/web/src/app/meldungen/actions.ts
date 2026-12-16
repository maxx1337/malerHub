"use server";
import { ForbiddenError } from "@malerhub/auth";
import { revalidatePath } from "next/cache";
import { MODULE_ID, statusInput } from "@/modules/reports/domain";
import { type Result, setReportStatus } from "@/modules/reports/service";
import { db } from "@/server/db";
import { publishAfterResponse } from "@/server/live";
import { requireModule } from "@/server/modules";
import { requirePermission } from "@/server/session";

export type ActionState = Result | null;

/** Meldung erledigen bzw. wieder öffnen (Admin, Büro). */
export async function setStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  let ctx: Awaited<ReturnType<typeof requirePermission>>["ctx"];
  try {
    ({ ctx } = await requirePermission("reports.manage"));
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: "Dafür haben Sie keine Berechtigung." };
    throw e;
  }
  await requireModule(ctx, MODULE_ID);
  const parsed = statusInput.safeParse({ reportId: form.get("reportId"), done: form.get("done") === "1" });
  if (!parsed.success) return { ok: false, message: "Bitte die Angaben prüfen." };
  const result = await setReportStatus(db(), ctx, parsed.data);
  if (result.ok) {
    revalidatePath("/meldungen", "layout");
    publishAfterResponse(ctx.tenantId, "reports");
  }
  return result;
}
