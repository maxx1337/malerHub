import "server-only";
import { parseServerEnv } from "@malerhub/shared/env";

let cached: ReturnType<typeof parseServerEnv> | undefined;

export function serverEnv() {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** Spracheingabe bei Meldungen eingerichtet (ADR 0039)? */
export function voiceInputEnabled(): boolean {
  return Boolean(serverEnv().TRANSCRIPTION_API_KEY);
}
