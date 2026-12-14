import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { operatorImportKey } from "./helpers";

const url = "/api/import/winworker/v1";

const material = { externalId: "A1", articleNumber: "ART-1", name: "Farbe", unit: null, active: true };
const batch = (rows: unknown[] = [material]) => ({
  runId: randomUUID(),
  entity: "materials",
  chunk: { index: 0, total: 1 },
  rows,
});

test.describe("Import-API (WinWorker-Sync)", () => {
  let auth: Record<string, string>;
  test.beforeAll(() => {
    auth = { authorization: `Bearer ${operatorImportKey()}` };
  });

  test("nimmt einen gültigen Schnappschuss an", async ({ request }) => {
    const res = await request.post(url, { headers: auth, data: batch() });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ status: "complete", receivedChunks: 1, totalChunks: 1 });
  });

  test("lehnt fehlende und falsche Schlüssel ab", async ({ request }) => {
    expect((await request.post(url, { data: batch() })).status()).toBe(401);
    const wrong = { authorization: `Bearer mh_imp_${"x".repeat(43)}` };
    expect((await request.post(url, { headers: wrong, data: batch() })).status()).toBe(401);
  });

  test("meldet ungültige Felder ohne Werte", async ({ request }) => {
    const res = await request.post(url, {
      headers: auth,
      data: batch([{ ...material, name: "Geheimer Wert", active: "ja" }]),
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_batch", fields: ["rows.0.active"] });
  });
});
