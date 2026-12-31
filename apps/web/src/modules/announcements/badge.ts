import { announcements, inboxReads, type TenantTx } from "@malerhub/db";
import { and, count, isNull, or, type SQL, sql } from "drizzle-orm";
import { ANNOUNCEMENTS_INBOX } from "./domain";

/** Seit wann der Aushang „neu“ ist: angelegt oder nach einer Änderung erneut angekündigt. */
export const announcedAt = sql`coalesce(${announcements.reannouncedAt}, ${announcements.createdAt})`;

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
  for (const userId of userIds) {
    const [row] = await tx
      .select({ n: count() })
      .from(announcements)
      .where(and(current, sql`${announcedAt} > ${seenAtOf(userId)}`));
    result.set(userId, row?.n ?? 0);
  }
  return result;
}

/**
 * Zeitpunkt „zuletzt angesehen“ als SQL-Ausdruck, damit der Vergleich in der Datenbank bleibt
 * (Postgres speichert Mikrosekunden, ein JS-Datum nur Millisekunden: sonst wäre der eigene Aushang neu).
 */
export const seenAtOf = (userId: string) =>
  sql`coalesce((select ${inboxReads.seenAt} from ${inboxReads} where ${inboxReads.userId} = ${userId} and ${inboxReads.inbox} = ${ANNOUNCEMENTS_INBOX}), '-infinity'::timestamptz)`;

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
