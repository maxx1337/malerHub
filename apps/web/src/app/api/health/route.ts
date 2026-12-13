import { db } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db().ping();
    return Response.json({ status: "ok", db: "ok" });
  } catch {
    // Keine Details nach außen und keine personenbezogenen Daten ins Log.
    console.error("health: Datenbank nicht erreichbar");
    return Response.json({ status: "error", db: "unreachable" }, { status: 503 });
  }
}
