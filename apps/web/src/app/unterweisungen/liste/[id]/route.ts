import * as z from "zod";
import { today } from "@/modules/training/domain";
import { pdfResponse, trainingAccess } from "@/modules/training/http";
import { buildSignatureListPdf } from "@/modules/training/pdf";
import { exportSignatureList } from "@/modules/training/service";
import { loadLetterhead } from "@/server/branding";
import { db } from "@/server/db";
import { loadReportFonts, reportFileName } from "@/server/report-pdf";
import { fileStorage } from "@/server/storage";

/** Liste eines Themas zum Ausdrucken und Unterschreiben. Der Export wird protokolliert. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await trainingAccess("training.view");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const list = z.uuid().safeParse(id).success ? await exportSignatureList(db(), ctx, id) : null;
  if (!list) return new Response(null, { status: 404 });
  const generatedOn = today();
  const pdf = await buildSignatureListPdf({
    ...list,
    generatedOn,
    fonts: await loadReportFonts(),
    letterhead: await loadLetterhead(db(), fileStorage(), ctx),
  });
  return pdfResponse(pdf, reportFileName("unterschriftenliste", generatedOn));
}
