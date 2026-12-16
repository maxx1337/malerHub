import { getCurrentUser } from "@/server/session";

/**
 * Angemeldete Person für die Outbox auf dem Handy (nur die eigene ID, nichts weiter).
 * Dieselbe ID prüfen die Upload-Endpunkte (`checkOutboxRequest`); die Outbox sendet nur
 * Einträge dieser Person und zählt nur diese im Hinweis-Banner.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  return Response.json({ ownerId: user.ctx.userId }, { headers: { "Cache-Control": "no-store" } });
}
