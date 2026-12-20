import { importBatchSchema, WINWORKER_IMPORT_MAX_ROWS } from "@malerhub/shared/winworker-import";
import { describe, expect, it, vi } from "vitest";
import { chunk, createImportClient, ImportError } from "./push";

const RUN_ID = "0b7c6f3e-8a1d-4c55-9d1e-2f0a9b8c7d6e";
const API_KEY = "k".repeat(40);
const material = (i: number) => ({
  externalId: `A${i}`,
  articleNumber: `ART-${i}`,
  name: "Farbe",
  unit: null,
  active: true,
});

function setup(responses: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responses.shift() ?? Response.json({ status: "held", receivedChunks: 1, totalChunks: 1 });
    if (next instanceof Error) throw next;
    return next;
  });
  const sleep = vi.fn(async () => {});
  const client = createImportClient({
    baseUrl: "https://app.example.test",
    apiKey: API_KEY,
    fetch: fetchMock as unknown as typeof fetch,
    sleep,
  });
  return { client, calls, sleep };
}

describe("chunk", () => {
  it("teilt in Blöcke der Maximalgröße", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe("createImportClient", () => {
  it("sendet einen leeren Schnappschuss als einen Block ohne Zeilen", async () => {
    const { client, calls } = setup([
      Response.json({ status: "complete", receivedChunks: 1, totalChunks: 1 }),
    ]);
    await expect(client.push(RUN_ID, "assignments", [])).resolves.toEqual({ chunks: 1, status: "complete" });
    expect(calls).toHaveLength(1);
    const body = JSON.parse(String(calls[0]?.init.body));
    expect(importBatchSchema.parse(body)).toMatchObject({
      entity: "assignments",
      chunk: { index: 0, total: 1 },
      rows: [],
    });
  });

  it("sendet vertragskonforme Blöcke mit API-Key und Idempotenz-Schlüssel", async () => {
    const { client, calls } = setup([]);
    const rows = Array.from({ length: WINWORKER_IMPORT_MAX_ROWS + 1 }, (_, i) => material(i));
    await expect(client.push(RUN_ID, "materials", rows)).resolves.toEqual({ chunks: 2, status: "held" });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe("https://app.example.test/api/import/winworker/v1");
    const headers = calls[1]?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(headers["idempotency-key"]).toBe(`${RUN_ID}:materials:1`);
    expect(calls[0]?.init.redirect).toBe("error");
    const batch = importBatchSchema.parse(JSON.parse(String(calls[1]?.init.body)));
    expect(batch.chunk).toEqual({ index: 1, total: 2 });
    expect(batch.rows).toHaveLength(1);
  });

  it("behält ein Pfad-Präfix der Basis-URL", async () => {
    const calls: string[] = [];
    const client = createImportClient({
      baseUrl: "https://host.example.test/malerhub",
      apiKey: API_KEY,
      fetch: (async (url: string) => {
        calls.push(url);
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
    });
    await client.push(RUN_ID, "materials", [material(1)]);
    expect(calls).toEqual(["https://host.example.test/malerhub/api/import/winworker/v1"]);
  });

  it("wiederholt bei Netzwerkfehler, 429 (Retry-After) und 503", async () => {
    const { client, calls, sleep } = setup([
      new TypeError("fetch failed"),
      new Response(null, { status: 429, headers: { "retry-after": "7" } }),
      new Response(null, { status: 503 }),
    ]);
    await client.push(RUN_ID, "materials", [material(1)]);
    expect(calls).toHaveLength(4);
    expect(sleep).toHaveBeenNthCalledWith(2, 7000);
  });

  it("bricht bei 4xx sofort ab, ohne den Key zu verraten", async () => {
    const { client, calls } = setup([new Response(null, { status: 401 })]);
    const error = await client.push(RUN_ID, "materials", [material(1)]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImportError);
    expect((error as ImportError).status).toBe(401);
    expect(String(error)).not.toContain(API_KEY);
    expect(calls).toHaveLength(1);
  });

  it("gibt nach 4 Versuchen auf", async () => {
    const { client, calls } = setup(Array.from({ length: 4 }, () => new Response(null, { status: 502 })));
    await expect(client.push(RUN_ID, "materials", [material(1)])).rejects.toThrowError(
      /nach 4 Versuchen \(HTTP 502\)/,
    );
    expect(calls).toHaveLength(4);
  });
});
