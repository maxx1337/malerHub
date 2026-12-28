import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { ping, env } = vi.hoisted(() => ({
  ping: vi.fn(),
  env: { APP_VERSION: undefined as string | undefined, APP_INSTANCE: undefined as string | undefined },
}));
vi.mock("@/server/db", () => ({ db: () => ({ ping }) }));
vi.mock("@/server/env", () => ({ serverEnv: () => env }));

afterEach(() => {
  ping.mockReset();
  env.APP_VERSION = undefined;
  env.APP_INSTANCE = undefined;
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  it("nennt Commit und Instanz, damit deploy.sh beides prüfen kann", async () => {
    env.APP_VERSION = "abc123";
    env.APP_INSTANCE = "malerhub-staging";
    expect(await (await GET()).json()).toEqual({
      status: "ok",
      db: "ok",
      version: "abc123",
      instance: "malerhub-staging",
    });
  });

  it("lässt beides weg, wenn es unbekannt ist", async () => {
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
