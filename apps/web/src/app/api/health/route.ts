import { db } from "@/server/db";
import { serverEnv } from "@/server/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db().ping();
    // deploy.sh prüft daran, dass wirklich der neue Stand antwortet.
    return Response.json({ status: "ok", db: "ok", version: serverEnv().APP_VERSION || undefined });
  } catch {
    // Keine Details nach außen und keine personenbezogenen Daten ins Log.
    console.error("health: Datenbank nicht erreichbar");
    return Response.json({ status: "error", db: "unreachable" }, { status: 503 });
  }
}
