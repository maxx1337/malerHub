import { z } from "zod";
import { db } from "@/server/db";
import { storePushSubscription } from "@/server/push-subscriptions";
import { getCurrentUser } from "@/server/session";

const body = z.object({ oldEndpoint: z.string().max(2048).nullable(), subscription: z.unknown() });

/**
 * Erneuertes Push-Abo aus dem Service Worker (`pushsubscriptionchange`). Nur gleicher Ursprung
 * (JSON erzwingt bei fremden Seiten eine CORS-Vorabprüfung, die es hier nicht gibt) und nur mit
 * Anmeldung. Ohne Anmeldung gleicht die App beim nächsten Start ab.
 */
export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 415 });
  }
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const ok = await storePushSubscription(db(), user.ctx, parsed.data.subscription, parsed.data.oldEndpoint);
  return new Response(null, { status: ok ? 204 : 400 });
}
