import { describe, expect, it, vi } from "vitest";
import { hostTenantId, publicBranding } from "@/server/auth";
import { GET } from "./route";

vi.mock("@/server/auth", () => ({ hostTenantId: vi.fn(), publicBranding: vi.fn() }));

const ID = "0b8f7c1e-1111-4222-8333-944455556666";
const row = (name: string) => ({
  tenantId: "t",
  publicId: ID,
  displayName: name,
  shortName: name,
  iconBackground: "#ffffff",
  iconVersion: null,
  accentColor: null,
  logoVersion: null,
  logoWidth: null,
  logoHeight: null,
});
const name = async (url: string) => {
  const res = await GET(new Request(url, { headers: { host: "app.betrieb.test" } }));
  expect(res.headers.get("content-type")).toContain("application/manifest+json");
  return ((await res.json()) as { name: string }).name;
};

describe("/manifest.webmanifest", () => {
  it("nimmt den Betrieb aus ?b=, sonst aus der eigenen Adresse, sonst MalerHub", async () => {
    vi.mocked(publicBranding).mockImplementation(async (by) =>
      row("publicId" in by ? "Aus Kennung" : "Aus Adresse"),
    );
    vi.mocked(hostTenantId).mockResolvedValue("t");
    expect(await name(`http://x/manifest.webmanifest?b=${ID}`)).toBe("Aus Kennung");
    expect(await name("http://x/manifest.webmanifest?b=unsinn")).toBe("Aus Adresse");
    vi.mocked(hostTenantId).mockResolvedValue(null);
    expect(await name("http://x/manifest.webmanifest")).toBe("MalerHub");
  });
});
