"use server";
import { ForbiddenError } from "@malerhub/auth";
import { revalidatePath } from "next/cache";
import { MODULE_ID, statusInput } from "@/modules/reports/domain";
import { type Result, setReportStatus } from "@/modules/reports/service";
import { db } from "@/server/db";
import { triggerReportsRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { requireModule } from "@/server/modules";
import { requirePermission } from "@/server/session";

export type ActionState = Result | null;

/** Status ändern: in Arbeit nehmen, erledigen, wieder öffnen (Admin, Büro). */
export async function setStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  let ctx: Awaited<ReturnType<typeof requirePermission>>["ctx"];
  try {
    ({ ctx } = await requirePermission("reports.manage"));
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: "Dafür haben Sie keine Berechtigung." };
    throw e;
  }
  await requireModule(ctx, MODULE_ID);
  const parsed = statusInput.safeParse({
    reportId: form.get("reportId"),
    status: form.get("status"),
    reply: form.get("reply") ?? undefined,
  });
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Bitte die Angaben prüfen." };
  const result = await setReportStatus(db(), ctx, parsed.data);
  if (result.ok) {
    revalidatePath("/meldungen", "layout");
    publishAfterResponse(ctx.tenantId, "reports");
    // Meldende Person über das Erledigen informieren (Push nur aus Jobs).
    if (parsed.data.status === "done") await triggerReportsRun();
  }
  return result;
}
