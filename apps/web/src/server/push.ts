import "server-only";
import { pushSubscriptions, type TenantContext } from "@malerhub/db";
import { and, eq, inArray } from "drizzle-orm";
import { sendNotification } from "web-push";
import type { PushMessage } from "@/lib/push/subscription";
import { db } from "./db";
import { serverEnv } from "./env";
import { deliverPush, type PushSender } from "./push-delivery";

/** Öffentlicher VAPID-Schlüssel für den Browser; `undefined` = Push nicht eingerichtet. */
export function vapidPublicKey(): string | undefined {
  return serverEnv().VAPID_PUBLIC_KEY;
}

/**
 * Versand mit den VAPID-Schlüsseln der App; `null` = Push nicht eingerichtet.
 * Benachrichtigungen an andere Personen sendet nur der Job-Dienst (liest deren Abos, ADR 0018).
 */
export function webPushSender(): PushSender | null {
  const env = serverEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) return null;
  const vapidDetails = {
    subject: env.VAPID_SUBJECT,
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };
  return (subs, message) =>
    deliverPush(subs, message, (subscription, payload) =>
      sendNotification(subscription, payload, { vapidDetails, TTL: 24 * 60 * 60, timeout: 10_000 }),
    );
}

/** Benachrichtigung an alle Geräte der Person aus `ctx` (RLS: nur eigene Abos lesbar). */
export async function sendPushToSelf(ctx: TenantContext, message: PushMessage): Promise<number> {
  const send = webPushSender();
  if (!send) return 0;

  const subs = await db().withTenant(ctx, (tx) =>
    tx
      .select({
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, ctx.userId)),
  );
  // Netzwerkaufrufe außerhalb der Transaktion.
  const { sent, expired } = await send(subs, message);
  if (expired.length > 0) {
    await db().withTenant(ctx, (tx) =>
      tx
        .delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.userId, ctx.userId), inArray(pushSubscriptions.endpoint, expired))),
    );
  }
  return sent;
}
