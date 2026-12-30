import { type SeedUserKey, seedContext } from "@malerhub/db/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./modules", () => ({ tenantModules: vi.fn() }));

import { tenantModules } from "./modules";
import { type NavGroup, navItems } from "./nav";

const ALL = ["reports", "announcements", "license-check", "training"];
const labels = async (key: SeedUserKey, group: NavGroup) =>
  (await navItems(seedContext(key))).filter((i) => i.group === group).map((i) => i.label);

beforeEach(() => {
  vi.mocked(tenantModules).mockResolvedValue(ALL);
});

describe("Navigation", () => {
  it("Hauptbereiche in fester Reihenfolge, für alle Rollen", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement", "aWorker1"] as const) {
      expect(await labels(key, "main")).toEqual([
        "Baustellen",
        "Meldungen",
        "Aushänge",
        "Führerscheinkontrolle",
        "Unterweisungen",
      ]);
      expect(await labels(key, "help")).toEqual(["Suchen", "Hilfe"]);
      expect(await labels(key, "profile")).toEqual(["Mein Konto", "Dieses Gerät"]);
    }
  });

  it("Verwaltung nur mit Recht", async () => {
    expect(await labels("aAdmin", "admin")).toEqual([
      "Team",
      "WinWorker-Importe",
      "Protokoll",
      "Rechte",
      "Erscheinungsbild",
    ]);
    expect(await labels("aOffice", "admin")).toEqual(["Team"]);
    expect(await labels("aWorker1", "admin")).toEqual([]);
  });

  it("abgeschaltete Module fehlen überall", async () => {
    vi.mocked(tenantModules).mockResolvedValue(["announcements"]);
    expect(await labels("aAdmin", "main")).toEqual(["Baustellen", "Aushänge"]);
  });

  it("unten höchstens vier feste Ziele, der Rest steht unter „Mehr“", async () => {
    const items = await navItems(seedContext("aAdmin"));
    expect(items.filter((i) => i.tab).map((i) => i.label)).toEqual(["Baustellen", "Meldungen", "Aushänge"]);
  });
});
