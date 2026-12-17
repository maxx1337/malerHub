import { beforeEach, describe, expect, it, vi } from "vitest";
import { type CurrentUser, getCurrentUser } from "@/server/session";
import { GET } from "./route";

vi.mock("@/server/session", () => ({ getCurrentUser: vi.fn() }));

const userId = "00000000-0000-4000-8000-000000000104";
const currentUser = vi.mocked(getCurrentUser);

beforeEach(() => {
  currentUser.mockReset();
});

describe("GET /api/outbox/owner", () => {
  it("ohne Sitzung: 401, nicht zwischengespeichert", async () => {
    currentUser.mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("mit Sitzung: nur die eigene ID, nicht zwischengespeichert", async () => {
    const user: CurrentUser = {
      ctx: { tenantId: "00000000-0000-4000-8000-000000000001", userId, role: "worker" },
      displayName: "Test",
      sessionId: "s1",
    };
    currentUser.mockResolvedValueOnce(user);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ownerId: userId });
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });
});
