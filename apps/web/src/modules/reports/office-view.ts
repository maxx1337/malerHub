import { authorize } from "@malerhub/auth";
import { type AppDatabase, type ReportStatus, reports, type TenantContext } from "@malerhub/db";
import { count, eq } from "drizzle-orm";
import { withModule } from "@/server/module-guard";
import { MODULE_ID } from "./domain";

/** Anzahl aller offenen Meldungen im Betrieb (Reiter „Offen“), unabhängig von den Filtern. */
export async function openReportCount(db: AppDatabase, ctx: TenantContext): Promise<number> {
  authorize(ctx, "reports.view");
  const [row] = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx.select({ n: count() }).from(reports).where(eq(reports.status, "open")),
  );
  return row?.n ?? 0;
}

/**
 * Status einer Meldung, damit ein Link ohne Reiter (`/meldungen/alle?m=<id>`) auch dann ankommt, wenn
 * sie inzwischen in Arbeit oder erledigt ist. Liefert keine Inhalte, daher ohne Protokoll.
 */
export async function reportStatusOf(
  db: AppDatabase,
  ctx: TenantContext,
  reportId: string,
): Promise<ReportStatus | null> {
  authorize(ctx, "reports.view");
  const [row] = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx.select({ status: reports.status }).from(reports).where(eq(reports.id, reportId)),
  );
  return row?.status ?? null;
}
