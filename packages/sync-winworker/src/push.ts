import {
  type ImportBatch,
  type ImportEntity,
  type ImportRow,
  WINWORKER_IMPORT_MAX_ROWS,
  WINWORKER_IMPORT_PATH,
} from "@malerhub/shared/winworker-import";

export interface ImportClientOptions {
  baseUrl: string;
  apiKey: string;
  /** Für Tests austauschbar. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  timeoutMs?: number;
}

export interface ImportClient {
  push<E extends ImportEntity>(runId: string, entity: E, rows: ImportRow<E>[]): Promise<{ chunks: number }>;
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
  const maxAttempts = options.maxAttempts ?? 4;
  const timeoutMs = options.timeoutMs ?? 30_000;
  // Relativ anhängen, damit ein Pfad-Präfix in der Basis-URL erhalten bleibt.
  const base = options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`;
  const url = new URL(WINWORKER_IMPORT_PATH.slice(1), base).toString();

  async function send(batch: ImportBatch): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      let status: number | undefined;
      let retryAfter: string | null = null;
      try {
        const res = await doFetch(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            "content-type": "application/json",
            // Gleicher Block = gleicher Schlüssel: Wiederholungen sind für die API erkennbar.
            "idempotency-key": `${batch.runId}:${batch.entity}:${batch.chunk.index}`,
          },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "error", // API-Key nie an ein Umleitungsziel schicken
        });
        await res.body?.cancel(); // Verbindung freigeben, Inhalt wird nicht gebraucht
        if (res.ok) return;
        status = res.status;
        retryAfter = res.headers.get("retry-after");
        if (!RETRYABLE_STATUS.has(status)) {
          throw new ImportError(`Import-API lehnt ${batch.entity} ab (HTTP ${status}).`, status);
        }
      } catch (e) {
        if (e instanceof ImportError) throw e;
        // Netzwerkfehler/Timeout: wiederholen. Fehlertext ohne URL/Key.
      }
      if (attempt >= maxAttempts) {
        throw new ImportError(
          `Import-API nicht erreichbar für ${batch.entity} nach ${attempt} Versuchen${status ? ` (HTTP ${status})` : ""}.`,
          status,
        );
      }
      await sleep(retryDelayMs(attempt, retryAfter));
    }
  }

  return {
    async push(runId, entity, rows) {
      const chunks = chunk(rows);
      for (const [index, part] of chunks.entries()) {
        await send({ runId, entity, chunk: { index, total: chunks.length }, rows: part } as ImportBatch);
      }
      return { chunks: chunks.length };
    },
  };
}
