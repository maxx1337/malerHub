import { isLiveTopic, type LiveTopic, liveBus } from "@/server/live";
import { getCurrentUser } from "@/server/session";

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;

/**
 * Ereignisstrom (Server-Sent Events) für die eigenen Betriebsdaten: pro Änderung eine Zeile
 * `data: <Thema>` ohne Inhalte. Ohne Anmeldung 401 (der Browser verbindet dann nicht erneut).
 * `?topics=reports,license-check` filtert; Rechte prüfen erst die Seiten beim Neuladen.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });

  const wanted = (new URL(request.url).searchParams.get("topics") ?? "").split(",").filter(isLiveTopic);
  const topics = new Set<LiveTopic>(wanted);
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const unsubscribe = liveBus().subscribe(user.ctx.tenantId, (topic) => {
        if (topics.size === 0 || topics.has(topic)) send(`data: ${topic}\n\n`);
      });
      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      let closed = false;
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        request.signal.removeEventListener("abort", onAbort);
        try {
          controller.close();
        } catch {
          // schon geschlossen
        }
      };
      const onAbort = () => cleanup();
      request.signal.addEventListener("abort", onAbort);
      // Reconnect-Wartezeit des Browsers und sofortige Bestätigung der Verbindung.
      send("retry: 5000\n: verbunden\n\n");
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
