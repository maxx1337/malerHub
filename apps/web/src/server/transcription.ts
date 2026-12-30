/**
 * Spracheingabe (ADR 0039): schickt eine kurze Aufnahme an das Speech-to-Text-Modell (OpenAI-kompatible
 * Schnittstelle, Standard IONOS in Deutschland) und gibt nur den Text zurück. Aufnahme und Text werden
 * weder gespeichert noch geloggt. Ohne `TRANSCRIPTION_API_KEY` ist die Funktion aus.
 */
export interface TranscriptionConfig {
  url: string;
  model: string;
  apiKey: string;
}

/** Höchstens 2 Minuten Aufnahme; bei 32 kbit/s unter 1 MB, Safari (AAC) braucht etwas mehr. */
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 45_000;

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "mp4",
  "audio/ogg": "ogg",
};

/** Whisper erfindet bei Stille gern Abspann-Zeilen aus Videos. Solche Antworten gelten als „nichts gehört“. */
const SILENCE_ARTIFACTS =
  /^(untertitel(ung)?\b.*(zdf|amara|funk|ard)\b.*|vielen dank f(ü|ue)rs zuschauen[.!]?)$/i;

export function cleanTranscript(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  return SILENCE_ARTIFACTS.test(trimmed) ? "" : trimmed;
}

export class TranscriptionError extends Error {}

export async function transcribe(
  audio: Uint8Array,
  mimeType: string,
  config: TranscriptionConfig,
  send: typeof fetch = fetch,
): Promise<string> {
  const form = new FormData();
  form.set("file", new Blob([audio as BlobPart], { type: mimeType }), `aufnahme.${EXTENSIONS[mimeType]}`);
  form.set("model", config.model);
  form.set("language", "de");
  form.set("response_format", "json");
  const response = await send(config.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Nur der Status: Antworttexte könnten Inhalte enthalten.
  if (!response.ok) throw new TranscriptionError(`Status ${response.status}`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("text" in body) || typeof body.text !== "string") {
    throw new TranscriptionError("Antwort ohne Text");
  }
  return cleanTranscript(body.text);
}

/** `audio/webm;codecs=opus` → `audio/webm`; `null` für alles, was kein erlaubtes Audioformat ist. */
export function audioType(contentType: string | null): string | null {
  const type = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  return type in EXTENSIONS ? type : null;
}
