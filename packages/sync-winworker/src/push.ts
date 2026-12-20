import {
  type ImportBatch,
  type ImportEntity,
  type ImportResponse,
  type ImportRow,
  importResponseSchema,
  WINWORKER_IMPORT_MAX_ROWS,
  WINWORKER_IMPORT_PATH,
} from "@malerhub/shared/winworker-import";

export interface ImportClientOptions {
  baseUrl: string;
  apiKey: string;
  /** Für Tests austauschbar. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface ImportClient {
  /** `status` = Antwort auf den letzten Block (`complete`, `held` = von der App zurückgehalten). */
  push<E extends ImportEntity>(
    runId: string,
    entity: E,
    rows: ImportRow<E>[],
  ): Promise<{ chunks: number; status: ImportResponse["status"] | null }>;
}

export class ImportError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ImportError";
  }
}

const MAX_ATTEMPTS = 4;
const TIMEOUT_MS = 30_000;
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export function chunk<T>(rows: T[], size = WINWORKER_IMPORT_MAX_ROWS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

function retryDelayMs(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter ? Number(retryAfter) : Number.NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 5 * 60_000);
  return Math.min(1000 * 2 ** (attempt - 1), 30_000) + Math.floor(Math.random() * 250);
}

/** Schiebt Schnappschüsse blockweise an die Import-API. Nur ausgehend, API-Key im Header. */
export function createImportClient(options: ImportClientOptions): ImportClient {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // Relativ anhängen, damit ein Pfad-Präfix in der Basis-URL erhalten bleibt.
  const base = options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`;
  const url = new URL(WINWORKER_IMPORT_PATH.slice(1), base).toString();

  async function send(batch: ImportBatch): Promise<ImportResponse["status"] | null> {
    const body = JSON.stringify(batch);
    const headers = {
      authorization: `Bearer ${options.apiKey}`,
      "content-type": "application/json",
      // Gleicher Block = gleicher Schlüssel: Wiederholungen sind für die API erkennbar.
      "idempotency-key": `${batch.runId}:${batch.entity}:${batch.chunk.index}`,
    };
    for (let attempt = 1; ; attempt++) {
      let res: Response | undefined;
      try {
        res = await doFetch(url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: "error", // API-Key nie an ein Umleitungsziel schicken
        });
      } catch {
        // Netzwerkfehler/Timeout: wiederholen. Fehlertext ohne URL/Key.
      }
      if (res?.ok) {
        const answer = importResponseSchema.safeParse(await res.json().catch(() => null));
        return answer.success ? answer.data.status : null;
      }
      await res?.body?.cancel(); // Verbindung freigeben
      if (res && !RETRYABLE_STATUS.has(res.status)) {
        throw new ImportError(`Import-API lehnt ${batch.entity} ab (HTTP ${res.status}).`, res.status);
      }
      if (attempt >= MAX_ATTEMPTS) {
        throw new ImportError(
          `Import-API nicht erreichbar für ${batch.entity} nach ${attempt} Versuchen${res ? ` (HTTP ${res.status})` : ""}.`,
          res?.status,
        );
      }
      await sleep(retryDelayMs(attempt, res?.headers.get("retry-after") ?? null));
    }
  }

  return {
    async push(runId, entity, rows) {
      // Ein leerer Schnappschuss ist ein Block ohne Zeilen (nur für optionale Entitäten, siehe sync.ts).
      const parts = chunk(rows);
      const chunks = parts.length === 0 ? [[]] : parts;
      let status: ImportResponse["status"] | null = null;
      for (const [index, part] of chunks.entries()) {
        status = await send({
          runId,
          entity,
          chunk: { index, total: chunks.length },
          rows: part,
        } as ImportBatch);
      }
      return { chunks: chunks.length, status };
    },
  };
}
