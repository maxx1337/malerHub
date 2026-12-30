import { db } from "@/server/db";
import { serverEnv } from "@/server/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db().ping();
    // Zeigt, welcher Stand in welcher Instanz antwortet (docs/operations.md).
    const { APP_VERSION, APP_INSTANCE } = serverEnv();
    return Response.json({
      status: "ok",
      db: "ok",
      version: APP_VERSION || undefined,
      instance: APP_INSTANCE || undefined,
    });
  } catch {
    // Keine Details nach außen und keine personenbezogenen Daten ins Log.
    console.error("health: Datenbank nicht erreichbar");
    return Response.json({ status: "error", db: "unreachable" }, { status: 503 });
  }
}
