"use server";
import { pushSubscriptions, type TenantContext } from "@malerhub/db";
import { and, eq } from "drizzle-orm";
import { pushSubscriptionSchema } from "@/lib/push/subscription";
import { db } from "./db";
import { sendPushToSelf } from "./push";
import { requireUser } from "./session";

const endpointSchema = pushSubscriptionSchema.shape.endpoint;

/** Eigenes Abo mit diesem Endpunkt (RLS lässt ohnehin nur eigene Zeilen zu). */
const ownSubscription = (ctx: TenantContext, endpoint: string) =>
  and(eq(pushSubscriptions.userId, ctx.userId), eq(pushSubscriptions.endpoint, endpoint));

/** Ist dieses Gerät (Endpunkt) für die angemeldete Person registriert? */
export async function isPushRegistered(input: string): Promise<boolean> {
  const { ctx } = await requireUser();
  const endpoint = endpointSchema.safeParse(input).data;
  if (!endpoint) return false;
  const rows = await db().withTenant(ctx, (tx) =>
    tx.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(ownSubscription(ctx, endpoint)),
  );
  return rows.length > 0;
}

export async function savePushSubscription(input: unknown): Promise<{ ok: boolean }> {
  const { ctx } = await requireUser();
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { endpoint, keys } = parsed.data;
  const ok = await db().withTenant(ctx, async (tx) => {
    await tx
      .insert(pushSubscriptions)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth })
      .onConflictDoNothing({ target: pushSubscriptions.endpoint });
    // Schon vorhanden (eigenes Abo) zählt als Erfolg; fremdes Abo bleibt unsichtbar → false.
    const rows = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(ownSubscription(ctx, endpoint));
    return rows.length > 0;
  });
  return { ok };
}

export async function deletePushSubscription(input: string): Promise<void> {
  const { ctx } = await requireUser();
  const endpoint = endpointSchema.safeParse(input).data;
  if (!endpoint) return;
  await db().withTenant(ctx, (tx) => tx.delete(pushSubscriptions).where(ownSubscription(ctx, endpoint)));
}

/** Testnachricht an die eigenen Geräte. Gibt die Anzahl erreichter Geräte zurück. */
export async function sendTestPush(): Promise<number> {
  const { ctx } = await requireUser();
  return sendPushToSelf(ctx, {
    title: "MalerHub",
    body: "Benachrichtigungen funktionieren auf diesem Handy.",
    url: "/geraet",
  });
}
