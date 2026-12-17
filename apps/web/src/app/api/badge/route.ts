import { badgeCount } from "@/server/badge";
import { getCurrentUser } from "@/server/session";

/**
 * Zählerstand für das App-Symbol der angemeldeten Person (`BadgeSync` im Browser).
 * Ohne Anmeldung 0, damit ein abgemeldetes Gerät keinen alten Zähler behält.
 */
export async function GET() {
  const user = await getCurrentUser();
  const count = user ? await badgeCount(user.ctx) : 0;
  return Response.json({ count }, { headers: { "Cache-Control": "no-store" } });
}
