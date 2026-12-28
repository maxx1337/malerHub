import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { ping, env } = vi.hoisted(() => ({
  ping: vi.fn(),
  env: { APP_VERSION: undefined as string | undefined },
}));
vi.mock("@/server/db", () => ({ db: () => ({ ping }) }));
vi.mock("@/server/env", () => ({ serverEnv: () => env }));

afterEach(() => {
  ping.mockReset();
  env.APP_VERSION = undefined;
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  it("nennt den Commit des Images, damit deploy.sh den Stand prüfen kann", async () => {
    env.APP_VERSION = "abc123";
    expect(await (await GET()).json()).toEqual({ status: "ok", db: "ok", version: "abc123" });
  });

  it("lässt die Version weg, wenn sie unbekannt ist", async () => {
    env.APP_VERSION = "";
    expect(await (await GET()).json()).toEqual({ status: "ok", db: "ok" });
  });

  it("antwortet ohne Datenbank mit 503 und ohne Details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ping.mockRejectedValue(new Error("geheim"));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "error", db: "unreachable" });
  });
});
