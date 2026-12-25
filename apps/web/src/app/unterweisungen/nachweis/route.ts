import { today } from "@/modules/training/domain";
import { pdfResponse, trainingAccess } from "@/modules/training/http";
import { buildOverviewPdf } from "@/modules/training/pdf";
import { exportOverview } from "@/modules/training/service";
import { loadLetterhead } from "@/server/branding";
import { db } from "@/server/db";
import { loadReportFonts, reportFileName } from "@/server/report-pdf";
import { fileStorage } from "@/server/storage";

/** Übersicht aller Unterweisungen als PDF. Der Export wird protokolliert. */
export async function GET() {
  const ctx = await trainingAccess("training.view");
  if (ctx instanceof Response) return ctx;
  const generatedOn = today();
  const pdf = await buildOverviewPdf({
    ...(await exportOverview(db(), ctx)),
    generatedOn,
    fonts: await loadReportFonts(),
    letterhead: await loadLetterhead(db(), fileStorage(), ctx),
  });
  return pdfResponse(pdf, reportFileName("unterweisungen", generatedOn));
}
