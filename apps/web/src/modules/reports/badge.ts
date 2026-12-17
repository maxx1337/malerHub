import { inboxReads, reports, type TenantTx } from "@malerhub/db";
import { and, count, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";

/** Eingang der Meldungen: Zeitpunkt „zuletzt angesehen“ in `inbox_reads`. */
export const REPORTS_INBOX = "reports";

/**
 * Neue offene Meldungen je Person: offen, nicht selbst erstellt, nach dem letzten Ansehen der
 * Liste eingegangen. Grundlage für den Zähler am App-Symbol. Läuft als App-Nutzer (nur die eigene
 * Person, RLS) und im Job-Dienst (alle Empfänger eines Betriebs).
 */
export async function unseenReportCounts(
  tx: TenantTx,
  userIds: readonly string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>(userIds.map((id) => [id, 0]));
  if (userIds.length === 0) return result;
  const seen = await tx
    .select({ userId: inboxReads.userId, seenAt: inboxReads.seenAt })
    .from(inboxReads)
    .where(and(inArray(inboxReads.userId, [...userIds]), eq(inboxReads.inbox, REPORTS_INBOX)));
  const seenAt = new Map(seen.map((r) => [r.userId, r.seenAt]));
  for (const userId of userIds) {
    const since = seenAt.get(userId);
    const [row] = await tx
      .select({ n: count() })
      .from(reports)
      .where(
        and(
          eq(reports.status, "open"),
          or(isNull(reports.createdBy), ne(reports.createdBy, userId)),
          since ? gt(reports.createdAt, since) : sql`true`,
        ),
      );
    result.set(userId, row?.n ?? 0);
  }
  return result;
}

/** Liste der Meldungen angesehen: Zähler dieser Person beginnt bei null. */
export async function markReportsSeen(
  tx: TenantTx,
  ctx: { tenantId: string; userId: string },
  now = new Date(),
): Promise<void> {
  await tx
    .insert(inboxReads)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, inbox: REPORTS_INBOX, seenAt: now })
    .onConflictDoUpdate({ target: [inboxReads.userId, inboxReads.inbox], set: { seenAt: now } });
}
