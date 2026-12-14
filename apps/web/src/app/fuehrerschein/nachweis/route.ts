import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { can } from "@malerhub/auth";
import { tenants } from "@malerhub/db";
import { MODULE_ID, today } from "@/modules/license-check/domain";
import { buildReportPdf, type ReportFonts } from "@/modules/license-check/pdf";
import { exportOverview } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";

let fonts: Promise<ReportFonts> | undefined;
const loadFonts = () => {
  const dir = join(process.cwd(), "assets", "fonts");
  fonts ??= Promise.all([
    readFile(join(dir, "NotoSans-Regular.ttf")),
    readFile(join(dir, "NotoSans-Bold.ttf")),
  ]).then(([regular, bold]) => ({ regular, bold }));
  return fonts;
};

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
    fonts: await loadFonts(),
  });
  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="fuehrerscheinkontrolle-${day}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
