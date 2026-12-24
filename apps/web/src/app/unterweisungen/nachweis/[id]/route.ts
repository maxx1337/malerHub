import * as z from "zod";
import { today } from "@/modules/training/domain";
import { pdfResponse, trainingAccess } from "@/modules/training/http";
import { buildRecordPdf } from "@/modules/training/pdf";
import { exportRecord } from "@/modules/training/service";
import { loadLetterhead } from "@/server/branding";
import { db } from "@/server/db";
import { loadReportFonts, reportFileName } from "@/server/report-pdf";
import { fileStorage } from "@/server/storage";

/** Einzelner Nachweis mit Unterschrift: der eigene oder mit dem Recht zum Sehen. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await trainingAccess();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const record = z.uuid().safeParse(id).success ? await exportRecord(db(), ctx, id) : null;
  if (!record) return new Response(null, { status: 404 });
  const generatedOn = today();
  const pdf = await buildRecordPdf({
    record,
    generatedOn,
    fonts: await loadReportFonts(),
    letterhead: await loadLetterhead(db(), fileStorage(), ctx),
  });
  return pdfResponse(pdf, reportFileName("unterweisungsnachweis", generatedOn));
}
