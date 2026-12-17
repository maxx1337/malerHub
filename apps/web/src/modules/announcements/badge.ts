import { announcements, inboxReads, type TenantTx } from "@malerhub/db";
import { and, count, eq, gt, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { ANNOUNCEMENTS_INBOX } from "./domain";

const current = or(
  isNull(announcements.expiresOn),
  sql`${announcements.expiresOn} >= (now() at time zone 'Europe/Berlin')::date`,
);

/**
 * Neue, noch gültige Aushänge je Person seit dem letzten Ansehen der Liste. Läuft als App-Nutzer
 * (nur die eigene Person, RLS) und im Job-Dienst (alle Empfänger eines Betriebs).
 */
export async function unseenAnnouncementCounts(
  tx: TenantTx,
  userIds: readonly string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>(userIds.map((id) => [id, 0]));
  if (userIds.length === 0) return result;
  const seen = await tx
    .select({ userId: inboxReads.userId, seenAt: inboxReads.seenAt })
    .from(inboxReads)
    .where(and(inArray(inboxReads.userId, [...userIds]), eq(inboxReads.inbox, ANNOUNCEMENTS_INBOX)));
  const seenAt = new Map(seen.map((r) => [r.userId, r.seenAt]));
  for (const userId of userIds) {
    const since = seenAt.get(userId);
    const [row] = await tx
      .select({ n: count() })
      .from(announcements)
      .where(and(current, since ? gt(announcements.createdAt, since) : sql`true`));
    result.set(userId, row?.n ?? 0);
  }
  return result;
}

/** Liste angesehen (oder selbst geschrieben): ab jetzt ist nichts mehr neu. */
export async function markAnnouncementsSeen(
  tx: TenantTx,
  ctx: { tenantId: string; userId: string },
  at: Date | SQL = new Date(),
): Promise<void> {
  await tx
    .insert(inboxReads)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, inbox: ANNOUNCEMENTS_INBOX, seenAt: at })
    .onConflictDoUpdate({ target: [inboxReads.userId, inboxReads.inbox], set: { seenAt: at } });
}
