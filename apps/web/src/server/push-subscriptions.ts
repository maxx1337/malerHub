import { type AppDatabase, pushSubscriptions, type TenantContext } from "@malerhub/db";
import { and, eq } from "drizzle-orm";
import { pushSubscriptionSchema } from "@/lib/push/subscription";

/**
 * Push-Abos der angemeldeten Person (jede Rolle, nur eigene Geräte; RLS lässt ohnehin nur eigene
 * Zeilen zu). Eingaben kommen ungeprüft aus dem Browser und werden hier geprüft.
 */

const endpointSchema = pushSubscriptionSchema.shape.endpoint;

const ownSubscription = (ctx: TenantContext, endpoint: string) =>
  and(eq(pushSubscriptions.userId, ctx.userId), eq(pushSubscriptions.endpoint, endpoint));

/** Ist dieses Gerät (Endpunkt) für die Person aus `ctx` registriert? */
export async function isPushRegistered(
  db: AppDatabase,
  ctx: TenantContext,
  input: unknown,
): Promise<boolean> {
  const endpoint = endpointSchema.safeParse(input).data;
  if (!endpoint) return false;
  const rows = await db.withTenant(ctx, (tx) =>
    tx.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(ownSubscription(ctx, endpoint)),
  );
  return rows.length > 0;
}

/** Abo dieses Geräts der Person aus `ctx` löschen (fremde Abos bleiben unberührt). */
export async function deletePushSubscription(
  db: AppDatabase,
  ctx: TenantContext,
  input: unknown,
): Promise<void> {
  const endpoint = endpointSchema.safeParse(input).data;
  if (!endpoint) return;
  await db.withTenant(ctx, (tx) => tx.delete(pushSubscriptions).where(ownSubscription(ctx, endpoint)));
}

/**
 * Abo dieses Geräts für die Person aus `ctx` speichern. `true`, wenn es danach ihr gehört
 * (schon vorhanden zählt als Erfolg); ein fremdes Abo mit gleichem Endpunkt bleibt unsichtbar.
 * `replaces`: altes Abo desselben Geräts (Push-Dienst hat es erneuert), wird gelöscht.
 */
export async function storePushSubscription(
  db: AppDatabase,
  ctx: TenantContext,
  input: unknown,
  replaces?: string | null,
): Promise<boolean> {
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return false;
  const { endpoint, keys } = parsed.data;
  return db.withTenant(ctx, async (tx) => {
    if (replaces && replaces !== endpoint)
      await tx.delete(pushSubscriptions).where(ownSubscription(ctx, replaces));
    await tx
      .insert(pushSubscriptions)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth })
      .onConflictDoNothing({ target: pushSubscriptions.endpoint });
    const rows = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(ownSubscription(ctx, endpoint));
    return rows.length > 0;
  });
}
