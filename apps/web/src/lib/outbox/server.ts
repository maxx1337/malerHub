import { z } from "zod";
import { IDEMPOTENCY_HEADER, OUTBOX_OWNER_HEADER } from "./protocol";

/**
 * Für Upload-Endpunkte (nach `requireUser()`): Idempotency-Key lesen und prüfen, dass das Foto
 * von der angemeldeten Person stammt. Fehler als HTTP-Status (400 bzw. 409), sonst der Key.
 */
export function checkOutboxRequest(
  headers: Headers,
  userId: string,
): { idempotencyKey: string } | { status: 400 | 409 } {
  const idempotencyKey = headers.get(IDEMPOTENCY_HEADER) ?? "";
  if (!z.uuid().safeParse(idempotencyKey).success) return { status: 400 };
  if (headers.get(OUTBOX_OWNER_HEADER) !== userId) return { status: 409 };
  return { idempotencyKey };
}
