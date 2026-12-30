import { errorName } from "@/lib/error-name";
import { createRateLimiter, type RateLimiter } from "./rate-limit";
import { audioType, MAX_AUDIO_BYTES, type TranscriptionConfig, transcribe } from "./transcription";
import { readCapped } from "./uploads";

/** Je Person 30 Aufnahmen in 10 Minuten (Kosten je Aufnahme). Im Speicher je App-Instanz (ADR 0008). */
export const TRANSCRIPTION_LIMIT = { max: 30, windowMs: 10 * 60_000 };
const limiter = createRateLimiter(TRANSCRIPTION_LIMIT);

/**
 * Nach Anmeldung und Modulprüfung: Body ist die Aufnahme selbst (`Content-Type: audio/…`). Kein
 * einfacher Formular-Typ, fremde Seiten kommen damit nicht ohne CORS-Freigabe durch.
 */
export async function handleTranscription(
  request: Request,
  userId: string,
  config: TranscriptionConfig,
  deps: { send?: typeof fetch; limit?: RateLimiter } = {},
): Promise<Response> {
  const type = audioType(request.headers.get("content-type"));
  if (!type) return new Response(null, { status: 415 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_AUDIO_BYTES) {
    return new Response(null, { status: 413 });
  }
  const audio = await readCapped(request, MAX_AUDIO_BYTES);
  if (!audio) return new Response(null, { status: 413 });
  if (audio.length === 0) return new Response(null, { status: 400 });
  const retryAfter = (deps.limit ?? limiter).hit(userId);
  if (retryAfter !== null) {
    return new Response(null, { status: 429, headers: { "Retry-After": String(retryAfter) } });
  }
  try {
    const text = await transcribe(audio, type, config, deps.send);
    return Response.json({ text }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Nie Inhalte oder die Fehlermeldung des Dienstes loggen.
    console.error("Spracheingabe fehlgeschlagen:", errorName(error));
    return new Response(null, { status: 502 });
  }
}
