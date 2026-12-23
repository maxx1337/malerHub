"use server";
import { currentBrand } from "./brand";
import { db } from "./db";
import { sendPushToSelf } from "./push";
import * as subscriptions from "./push-subscriptions";
import { getCurrentUser, requireUser } from "./session";

/** Server Actions für die Seite „Gerät“ und den App-Start; nur Adapter auf `push-subscriptions.ts`. */

/** Ist dieses Gerät (Endpunkt) für die angemeldete Person registriert? */
export async function isPushRegistered(input: string): Promise<boolean> {
  const { ctx } = await requireUser();
  return subscriptions.isPushRegistered(db(), ctx, input);
}

export async function savePushSubscription(input: unknown): Promise<{ ok: boolean }> {
  const { ctx } = await requireUser();
  return { ok: await subscriptions.storePushSubscription(db(), ctx, input) };
}

export async function deletePushSubscription(input: string): Promise<void> {
  const { ctx } = await requireUser();
  await subscriptions.deletePushSubscription(db(), ctx, input);
}

/** Testnachricht an die eigenen Geräte. Gibt die Anzahl erreichter Geräte zurück. */
export async function sendTestPush(): Promise<number> {
  const { ctx } = await requireUser();
  const brand = await currentBrand();
  return sendPushToSelf(ctx, {
    title: brand.name,
    icon: brand.icons?.["icon-192.png"],
    body: "Benachrichtigungen funktionieren auf diesem Handy.",
    url: "/geraet",
  });
}

/**
 * Abgleich beim App-Start: Hat der Browser ein Abo, das dem Server fehlt (z. B. nach Erneuerung durch
 * den Push-Dienst ohne Anmeldung), wird es für die angemeldete Person gespeichert. Ohne Anmeldung nichts.
 */
export async function syncPushSubscription(input: unknown): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  await subscriptions.storePushSubscription(db(), user.ctx, input);
}
