import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createOutboxDb, type OutboxEntry } from "@/lib/outbox/outbox";
import { syncStateOf } from "@/lib/outbox/sync-state";
import { readPendingReports, toPendingReport } from "./pending-reports";

const owner = "00000000-0000-4000-8000-000000000104";
const site = "00000000-0000-4000-8000-0000000000a1";

const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: crypto.randomUUID(),
  ownerId: owner,
  url: "/api/meldungen",
  fields: { kind: "damage", siteId: site, text: "Fleck an der Wand" },
  createdAt: 1000,
  attempts: 0,
  nextAttemptAt: 0,
  status: "pending",
  ...over,
});

describe("Sync-Zustand je Meldung", () => {
  it("wartend heißt wird gesendet, fehlgeschlagen heißt nicht gesendet", () => {
    expect(syncStateOf({ status: "pending" })).toBe("sending");
    expect(syncStateOf({ status: "failed" })).toBe("failed");
  });

  it("übernimmt nur Text, Art und Baustelle, nie das Foto", () => {
    const withPhoto = entry({ file: { data: new ArrayBuffer(8), type: "image/jpeg", name: "meldung.jpg" } });
    const row = toPendingReport(withPhoto, owner);
    expect(row).toEqual({
      id: withPhoto.id,
      kind: "damage",
      text: "Fleck an der Wand",
      siteId: site,
      hasPhoto: true,
      createdAt: 1000,
      state: "sending",
    });
    expect(JSON.stringify(row)).not.toContain("jpeg");
  });

  it("leere Baustelle wird zu null, fremde Person und andere Ziele werden ignoriert", () => {
    expect(
      toPendingReport(entry({ fields: { kind: "other", siteId: "", text: "x" } }), owner)?.siteId,
    ).toBeNull();
    expect(toPendingReport(entry({ ownerId: "anderer" }), owner)).toBeNull();
    expect(toPendingReport(entry({ url: "/api/fuehrerschein/fotos" }), owner)).toBeNull();
    expect(toPendingReport(entry({ fields: { kind: "unbekannt", text: "x" } }), owner)).toBeNull();
  });

  it("liest eigene Meldungen aus der Outbox, neueste zuerst, mit Zustand", async () => {
    const db = createOutboxDb(`test-${crypto.randomUUID()}`);
    await db.entries.bulkAdd([
      entry({ id: "a", createdAt: 1 }),
      entry({ id: "b", createdAt: 2, status: "failed" }),
      entry({ id: "c", createdAt: 3, ownerId: "anderer" }),
    ]);
    const rows = await readPendingReports(owner, db);
    expect(rows.map((r) => [r.id, r.state])).toEqual([
      ["b", "failed"],
      ["a", "sending"],
    ]);
  });
});
