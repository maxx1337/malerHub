"use server";
import { pushSubscriptions } from "@malerhub/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { pushSubscriptionSchema } from "@/lib/push/subscription";
import { db } from "@/server/db";
import { sendPushToSelf } from "@/server/push";
import { requireUser } from "@/server/session";

const endpointSchema = z.string().min(1).max(2048);

/** Ist dieses Gerät (Endpunkt) für die angemeldete Person registriert? */
export async function isPushRegistered(input: string): Promise<boolean> {
  const { ctx } = await requireUser();
  const endpoint = endpointSchema.safeParse(input).data;
  if (!endpoint) return false;
  const rows = await db().withTenant(ctx, (tx) =>
    tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, ctx.userId), eq(pushSubscriptions.endpoint, endpoint))),
  );
  return rows.length > 0;
}

export async function savePushSubscription(input: unknown): Promise<{ ok: boolean }> {
  const { ctx } = await requireUser();
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { endpoint, keys } = parsed.data;
  const inserted = await db().withTenant(ctx, (tx) =>
    tx
      .insert(pushSubscriptions)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth })
      .onConflictDoNothing({ target: pushSubscriptions.endpoint })
      .returning({ id: pushSubscriptions.id }),
  );
  return { ok: inserted.length > 0 || (await isPushRegistered(endpoint)) };
}

export async function deletePushSubscription(input: string): Promise<void> {
  const { ctx } = await requireUser();
  const endpoint = endpointSchema.safeParse(input).data;
  if (!endpoint) return;
  await db().withTenant(ctx, (tx) =>
    tx
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, ctx.userId), eq(pushSubscriptions.endpoint, endpoint))),
  );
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
