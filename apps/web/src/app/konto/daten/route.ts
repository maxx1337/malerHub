import { EXPORT_FILENAME, myDataExport } from "@/server/data-export";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/session";

/** „Meine Daten herunterladen“: eigene Daten als JSON (jede Person, nur eigene). Protokolliert. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const data = await myDataExport(db(), user.ctx, user.sessionId);
  if (!data) return new Response(null, { status: 404 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${EXPORT_FILENAME}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
