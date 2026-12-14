import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { IMPORT_KEY_RE } from "@malerhub/shared/import-key";
import { expect, test } from "@playwright/test";

const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);
const url = "/api/import/winworker/v1";

/** API-Schlüssel über das Betreiber-Skript erzeugen (wie bei der Einrichtung eines Betriebs). */
function operatorImportKey(): string {
  const out = execFileSync(
    "pnpm",
    ["--silent", "--filter", "@malerhub/db", "import-key", "--tenant", "muster-maler", "--create", "E2E"],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
      },
    },
  );
  const key = out.toString().trim().split("\n").pop() ?? "";
  expect(key).toMatch(IMPORT_KEY_RE);
  return key;
}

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
