import { can } from "@malerhub/auth";
import { MODULE_ID, today } from "@/modules/license-check/domain";
import { buildReportPdf } from "@/modules/license-check/pdf";
import { exportOverview } from "@/modules/license-check/service";
import { loadLetterhead } from "@/server/branding";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { loadReportFonts, reportFileName } from "@/server/report-pdf";
import { getCurrentUser } from "@/server/session";
import { fileStorage } from "@/server/storage";

/** PDF-Nachweis (Admin, Büro, Geschäftsführung). Der Export wird protokolliert. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  if (!can(user.ctx, "license.view") || !(await tenantModules(user.ctx)).includes(MODULE_ID)) {
    return new Response(null, { status: 403 });
  }
  const { rows, settings, tenantName } = await exportOverview(db(), user.ctx);
  const day = today();
  const pdf = await buildReportPdf({
    tenantName,
    generatedOn: day,
    intervalMonths: settings.intervalMonths,
    rows,
    fonts: await loadReportFonts(),
    letterhead: await loadLetterhead(db(), fileStorage(), user.ctx),
  });
  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${reportFileName("fuehrerscheinkontrolle", day)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
