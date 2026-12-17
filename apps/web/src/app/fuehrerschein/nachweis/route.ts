import { can } from "@malerhub/auth";
import { tenants } from "@malerhub/db";
import { MODULE_ID, today } from "@/modules/license-check/domain";
import { buildReportPdf } from "@/modules/license-check/pdf";
import { exportOverview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { loadReportFonts, reportFileName } from "@/server/report-pdf";
import { getCurrentUser } from "@/server/session";

/** PDF-Nachweis (Admin, Büro, Geschäftsführung). Der Export wird protokolliert. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  if (!can(user.ctx, "license.view") || !(await tenantModules(user.ctx)).includes(MODULE_ID)) {
    return new Response(null, { status: 403 });
  }
  const { rows, settings } = await exportOverview(db(), user.ctx);
  const [tenant] = await db().withTenant(user.ctx, (tx) => tx.select({ name: tenants.name }).from(tenants));
  const day = today();
  const pdf = await buildReportPdf({
    tenantName: tenant?.name ?? "",
    generatedOn: day,
    intervalMonths: settings.intervalMonths,
    rows,
    fonts: await loadReportFonts(),
  });
  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${reportFileName("fuehrerscheinkontrolle", day)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
