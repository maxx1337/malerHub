import "server-only";
import type { TenantContext } from "@malerhub/db";
import { z } from "zod";
import { getCurrentUser } from "./session";
import { fileStorage, signedUrlKey } from "./storage";
import { verifySignedPath } from "./storage/signed-url";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

const empty = (status: number) => new Response(null, { status, headers: NO_STORE });

/**
 * Geschütztes Foto ausliefern: nur mit gültiger, kurzlebiger Signatur UND angemeldet. Nie im Cache
 * speichern. `deny` gibt den Status zurück, mit dem abgewiesen wird (Modul, Recht), sonst `null`;
 * `key` liefert den Speicherschlüssel, wenn die Person das Foto sehen darf. `read` liest die Datei
 * (Standard: direkt aus dem Speicher; verschlüsselte Fotos entschlüsseln hier).
 */
export async function protectedPhoto(
  request: Request,
  id: string,
  deny: (ctx: TenantContext) => Promise<number | null>,
  key: (ctx: TenantContext) => Promise<string | null>,
  read: (ctx: TenantContext, storageKey: string) => Promise<Uint8Array | null> = (_ctx, storageKey) =>
    fileStorage().get(storageKey),
): Promise<Response> {
  const url = new URL(request.url);
  if (!z.uuid().safeParse(id).success || !verifySignedPath(signedUrlKey(), url.pathname, url.searchParams)) {
    return empty(403);
  }
  const user = await getCurrentUser();
  if (!user) return empty(401);
  const denied = await deny(user.ctx);
  if (denied) return empty(denied);
  const photoKey = await key(user.ctx);
  const data = photoKey ? await read(user.ctx, photoKey) : null;
  if (!data) return empty(404);
  return new Response(data as BodyInit, {
    headers: { ...NO_STORE, "Content-Type": "image/jpeg", "Content-Disposition": "inline" },
  });
}
