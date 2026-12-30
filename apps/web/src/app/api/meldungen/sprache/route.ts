import { MODULE_ID } from "@/modules/reports/domain";
import { serverEnv } from "@/server/env";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";
import { handleTranscription } from "@/server/transcription-request";

/**
 * Spracheingabe (ADR 0039): Aufnahme rein, Text raus. Gespeichert wird nichts, die Meldung selbst geht
 * wie immer über die Outbox.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const env = serverEnv();
  if (!env.TRANSCRIPTION_API_KEY || !(await tenantModules(user.ctx)).includes(MODULE_ID)) {
    return new Response(null, { status: 404 });
  }
  return handleTranscription(request, user.ctx.userId, {
    url: env.TRANSCRIPTION_URL,
    model: env.TRANSCRIPTION_MODEL,
    apiKey: env.TRANSCRIPTION_API_KEY,
  });
}
