import type { ImportEntity } from "@malerhub/shared/winworker-import";
import { describe, expect, it, vi } from "vitest";
import { type ImportClient, ImportError } from "./push";
import { createMockSource } from "./source/mock";
import type { RawRow, WinWorkerSource } from "./source/types";
import { runSync } from "./sync";

function collectingLogger() {
  const lines: string[] = [];
  return { lines, logger: { info: (m: string) => lines.push(m), warn: (m: string) => lines.push(m) } };
}

const fakeClient = () => {
  const push = vi.fn<ImportClient["push"]>(async () => ({ chunks: 1, status: "complete" }));
  return { push, client: { push } };
};

describe("runSync", () => {
  it("überträgt alle Entitäten, Kunden vor Baustellen, mit einer Lauf-ID", async () => {
    const { push, client } = fakeClient();
    const { logger } = collectingLogger();
    const results = await runSync({ source: createMockSource(), client, logger, runId: "run-1" });

    expect(results.map((r) => [r.entity, r.outcome])).toEqual([
      ["customers", "pushed"],
      ["sites", "pushed"],
      ["employees", "pushed"],
      ["materials", "pushed"],
      ["assignments", "pushed"],
      ["siteContacts", "pushed"],
      ["siteItems", "pushed"],
      ["siteMaterials", "pushed"],
    ]);
    expect(push.mock.calls.every((c) => c[0] === "run-1")).toBe(true);
  });

  it("Probelauf sendet nichts", async () => {
    const { logger } = collectingLogger();
    const results = await runSync({ source: createMockSource(), client: null, logger });
    expect(results.every((r) => r.outcome === "dry-run")).toBe(true);
  });

  it("überträgt keine leeren oder stark fehlerhaften Schnappschüsse (Schutz vor Massendeaktivierung)", async () => {
    const mock = createMockSource();
    const source: WinWorkerSource = {
      read: async (entity: ImportEntity): Promise<RawRow[]> => {
        if (entity === "employees") return [];
        if (entity === "materials") return (await mock.read(entity)).map((r) => ({ ...r, name: null }));
        return mock.read(entity);
      },
      close: async () => {},
    };
    const { push, client } = fakeClient();
    const { lines, logger } = collectingLogger();
    const results = await runSync({ source, client, logger });

    expect(results.find((r) => r.entity === "employees")?.outcome).toBe("skipped");
    expect(results.find((r) => r.entity === "materials")?.outcome).toBe("skipped");
    expect(push.mock.calls.map((c) => c[1])).toEqual([
      "customers",
      "sites",
      "assignments",
      "siteContacts",
      "siteItems",
      "siteMaterials",
    ]);
    expect(lines.join("\n")).not.toMatch(/Dispersionsfarbe|Musterweg/);
  });

  it("leere Einteilung (Vertrag v1.1) wird als leerer Schnappschuss gesendet, nicht übersprungen", async () => {
    const mock = createMockSource();
    const source: WinWorkerSource = {
      read: async (entity) => (entity === "assignments" ? [] : mock.read(entity)),
      close: async () => {},
    };
    const { push, client } = fakeClient();
    const { logger } = collectingLogger();
    const results = await runSync({ source, client, logger });
    expect(results.find((r) => r.entity === "assignments")?.outcome).toBe("pushed");
    expect(push.mock.calls.find((c) => c[1] === "assignments")?.[2]).toEqual([]);
  });

  it("ältere App ohne die neuen Entitäten (HTTP 400): übersprungen statt Abbruch", async () => {
    const push = vi.fn<ImportClient["push"]>(async (_run, entity) => {
      if (entity === "assignments" || entity === "siteItems") throw new ImportError("abgelehnt", 400);
      return { chunks: 1, status: "complete" };
    });
    const { lines, logger } = collectingLogger();
    const results = await runSync({ source: createMockSource(), client: { push }, logger });
    expect(results.filter((r) => r.outcome === "unsupported").map((r) => r.entity)).toEqual([
      "assignments",
      "siteItems",
    ]);
    expect(results.find((r) => r.entity === "sites")?.outcome).toBe("pushed");
    expect(lines.join("\n")).toContain("App noch nicht aktualisiert");
  });

  it("HTTP 400 bei einer Entität aus Vertrag v1 bleibt ein Fehler", async () => {
    const push = vi.fn<ImportClient["push"]>(async () => {
      throw new ImportError("abgelehnt", 400);
    });
    const { logger } = collectingLogger();
    await expect(runSync({ source: createMockSource(), client: { push }, logger })).rejects.toThrow();
  });
});
