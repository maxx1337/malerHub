import type { TenantContext } from "@malerhub/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/session", () => ({ getCurrentUser: vi.fn() }));

import { publishChange } from "@/server/live";
import { getCurrentUser } from "@/server/session";
import { GET } from "./route";

const currentUser = vi.mocked(getCurrentUser);
const ctx = { tenantId: "t1", userId: "u1", role: "worker" } as TenantContext;

async function readText(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const { value } = await reader.read();
  return new TextDecoder().decode(value);
}

describe("GET /api/live", () => {
  beforeEach(() => currentUser.mockReset());

  it("antwortet ohne Anmeldung mit 401", async () => {
    currentUser.mockResolvedValue(null);
    const res = await GET(new Request("http://x/api/live"));
    expect(res.status).toBe(401);
  });

  it("sendet Änderungen des eigenen Betriebs, gefiltert nach Thema", async () => {
    currentUser.mockResolvedValue({ ctx, displayName: "Test", sessionId: "s1" });
    const abort = new AbortController();
    const res = await GET(new Request("http://x/api/live?topics=reports", { signal: abort.signal }));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    expect(await readText(reader)).toContain("retry:");

    publishChange("andere", "reports");
    publishChange("t1", "license-check");
    publishChange("t1", "reports");
    expect(await readText(reader)).toBe("data: reports\n\n");
    abort.abort();
  });
});
