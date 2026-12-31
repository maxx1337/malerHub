import "server-only";
import { hashImportKey, isImportKeyFormat } from "@malerhub/shared/import-key";
import { type ImportResponse, importBatchSchema } from "@malerhub/shared/winworker-import";
import { importDb } from "./db";
import { triggerWinworkerApply } from "./jobs";
import { clientIp, createRateLimiter, type RateLimiter } from "./rate-limit";

/** Größter erlaubter Body (500 Zeilen ≈ 250 KB, mit Reserve). */
export const MAX_BODY_BYTES = 1_000_000;

const globalForLimits = globalThis as unknown as {
  __malerhubImportLimits?: { ip: RateLimiter; key: RateLimiter };
};
function limits() {
  globalForLimits.__malerhubImportLimits ??= {
    // Vor der Schlüsselprüfung: bremst Raten von Schlüsseln.
    ip: createRateLimiter({ max: 120, windowMs: 60_000 }),
    // Ein Lauf hat bei ~20 Mitarbeitenden nur wenige Blöcke; 60/min lässt viel Luft.
    key: createRateLimiter({ max: 60, windowMs: 60_000 }),
  };
  return globalForLimits.__malerhubImportLimits;
}

const json = (status: number, body: Record<string, unknown>, headers?: HeadersInit) =>
  Response.json(body, { status, headers });
const tooMany = (retryAfter: number) =>
  json(429, { error: "rate_limited" }, { "retry-after": String(retryAfter) });

/** Liest den Body höchstens bis `max` Bytes. `null` = zu groß. */
async function readLimited(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

/**
 * Import-API für den WinWorker-Sync (Vertrag v1, ADR 0013/0016).
 * Antworten enthalten nie Inhalte; Logs nur Fehlerart, keine Personendaten.
 */
export async function handleWinworkerImport(req: Request): Promise<Response> {
  try {
    return await handle(req);
  } catch {
    console.error("import: Verarbeitung fehlgeschlagen");
    return json(500, { error: "internal" });
  }
}

async function handle(req: Request): Promise<Response> {
  const ipWait = limits().ip.hit(clientIp(req));
  if (ipWait !== null) return tooMany(ipWait);

  const key = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!key || !isImportKeyFormat(key)) return json(401, { error: "unauthorized" });
  const keyHash = hashImportKey(key);
  const keyWait = limits().key.hit(keyHash);
  if (keyWait !== null) return tooMany(keyWait);
  // Schlüssel prüfen, bevor der Body gelesen und geparst wird (kein Aufwand für Unbekannte).
  if (!(await importDb().isValidKey(keyHash))) return json(401, { error: "unauthorized" });

  const body = await readLimited(req, MAX_BODY_BYTES);
  if (body === null) return json(413, { error: "payload_too_large" });
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return json(400, { error: "invalid_json" });
  }
  const batch = importBatchSchema.safeParse(parsed);
  if (!batch.success) {
    // Nur Pfade (z. B. rows.3.lastName), nie Werte.
    const fields = [...new Set(batch.error.issues.map((i) => i.path.join(".")))].slice(0, 50);
    return json(400, { error: "invalid_batch", fields });
  }
  const { runId, entity, chunk, rows } = batch.data;

  const result = await importDb().receive(keyHash, {
    runId,
    entity,
    index: chunk.index,
    total: chunk.total,
    rows: rows.map((r) => ({ externalId: r.externalId, data: r })),
  });
  if (result === null) return json(401, { error: "unauthorized" });
  if (result.kind === "conflict") return json(409, { error: "chunk_total_mismatch" });
  // Zurückgehalten: Der Job übernimmt nichts, sagt aber den Admins Bescheid.
  if (result.status !== "receiving") await triggerWinworkerApply();
  const answer: ImportResponse = {
    status: result.status,
    receivedChunks: result.receivedChunks,
    totalChunks: result.totalChunks,
  };
  return json(200, answer);
}
