import {
  pushSubscriptions,
  ROLE_KEYS,
  type RoleKey,
  type TenantTx,
  tenantBranding,
  users,
} from "@malerhub/db";
import { and, eq, inArray } from "drizzle-orm";
import { brandingUrl } from "@/lib/brand";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender, StoredSubscription } from "@/server/push-delivery";

/** Gemeinsame Schritte der Jobs beim Push an andere Personen (ADR 0018). */
export interface Recipient {
  id: string;
  role: RoleKey;
}

export type UserSubscription = StoredSubscription & { userId: string };

const isRoleKey = (value: string): value is RoleKey => (ROLE_KEYS as readonly string[]).includes(value);

/** Aktive Personen mit gültiger Rolle, auf Wunsch nur bestimmte Personen oder Rollen. */
export async function activePeople(
  tx: TenantTx,
  only: { ids?: readonly string[]; roles?: readonly RoleKey[] } = {},
): Promise<Recipient[]> {
  if (only.ids?.length === 0 || only.roles?.length === 0) return [];
  const rows = await tx
    .select({ id: users.id, role: users.roleKey })
    .from(users)
    .where(
      and(
        eq(users.status, "active"),
        only.ids ? inArray(users.id, [...only.ids]) : undefined,
        only.roles ? inArray(users.roleKey, [...only.roles]) : undefined,
      ),
    );
  return rows.flatMap((p) => (isRoleKey(p.role) ? [{ id: p.id, role: p.role }] : []));
}

/** Alle Push-Abos dieser Personen. */
export async function subscriptionsFor(
  tx: TenantTx,
  userIds: readonly string[],
): Promise<UserSubscription[]> {
  if (userIds.length === 0) return [];
  return tx
    .select({
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, [...userIds]));
}

/** Versand, der das Symbol des Betriebs mitschickt. Ohne eigenes Symbol oder bei Fehlern unverändert. */
export async function withBrandIcon(
  push: PushSender,
  jobs: JobsDatabase,
  tenantId: string,
): Promise<PushSender> {
  try {
    const [row] = await jobs.withTenant(tenantId, (tx) =>
      tx
        .select({ publicId: tenantBranding.publicId, iconVersion: tenantBranding.iconVersion })
        .from(tenantBranding),
    );
    if (!row?.iconVersion) return push;
    const icon = brandingUrl(row.publicId, row.iconVersion, "icon-192.png");
    return (subs, message) => push(subs, { ...message, icon });
  } catch (error) {
    console.warn(`Push: Symbol für Betrieb ${tenantId} nicht lesbar (${errorName(error)})`);
    return push;
  }
}

/** Vom Push-Dienst als ungültig gemeldete Abos löschen. */
export async function removeExpired(
  jobs: JobsDatabase,
  tenantId: string,
  expired: readonly string[],
): Promise<void> {
  if (expired.length === 0) return;
  await jobs.withTenant(tenantId, (tx) =>
    tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, [...expired])),
  );
}

/**
 * Sendet jedem Abo die Nachricht seiner Person (gleiche Nachrichten gebündelt) und löscht ungültige
 * Abos. Gibt die Zahl der gesendeten Pushes zurück. Außerhalb einer Transaktion aufrufen.
 */
export async function pushToSubscriptions(
  push: PushSender,
  jobs: JobsDatabase,
  tenantId: string,
  subs: readonly UserSubscription[],
  messageFor: (userId: string) => PushMessage,
): Promise<number> {
  const batches = new Map<string, { message: PushMessage; subs: UserSubscription[] }>();
  for (const sub of subs) {
    const message = messageFor(sub.userId);
    const key = JSON.stringify(message);
    const batch = batches.get(key) ?? { message, subs: [] };
    batch.subs.push(sub);
    batches.set(key, batch);
  }
  let sent = 0;
  const expired: string[] = [];
  const send = batches.size > 0 ? await withBrandIcon(push, jobs, tenantId) : push;
  for (const batch of batches.values()) {
    const result = await send(batch.subs, batch.message);
    sent += result.sent;
    expired.push(...result.expired);
  }
  await removeExpired(jobs, tenantId, expired);
  return sent;
}
