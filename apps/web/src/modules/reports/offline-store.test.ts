import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearOfflineSnapshot,
  dropOfflineSnapshotOfOthers,
  firstNameOf,
  OFFLINE_SITES_MAX_AGE_MS,
  readOfflineSnapshot,
  saveOfflineSnapshot,
} from "./offline-store";

const owner = "00000000-0000-4000-8000-000000000104";
const other = "00000000-0000-4000-8000-000000000105";
const sites = [
  { id: "00000000-0000-4000-8000-0000000000a1", label: "2026-041 – Treppenhaus streichen" },
  { id: "00000000-0000-4000-8000-0000000000a2", label: "2026-040 – Fassade Muster" },
];

let name: string;
let clock: number;
const now = () => clock;

beforeEach(() => {
  name = `test-${crypto.randomUUID()}`;
  clock = Date.UTC(2026, 11, 16, 8);
});

describe("Offline-Daten für Meldungen", () => {
  it("speichert Person, Vorname und Baustellen und liest sie wieder", async () => {
    expect(await readOfflineSnapshot({ name, now })).toBeNull();
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites }, { name, now });
    expect(await readOfflineSnapshot({ name, now })).toEqual({
      ownerId: owner,
      firstName: "Wanda",
      sites,
      savedAt: clock,
      stale: false,
      planCurrent: true,
    });
  });

  it("merkt sich die Einteilung je Baustelle und ob sie noch vom selben Tag ist", async () => {
    const planned = [{ ...sites[1], plan: "today" as const }, sites[0]] as typeof sites;
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites: planned }, { name, now });
    expect(await readOfflineSnapshot({ name, now })).toMatchObject({ sites: planned, planCurrent: true });
    // 22:59 UTC ist im Winter 23:59 in Deutschland, eine Minute später beginnt der nächste Tag.
    clock = Date.UTC(2026, 11, 16, 22, 59);
    expect((await readOfflineSnapshot({ name, now }))?.planCurrent).toBe(true);
    clock += 60_000;
    expect(await readOfflineSnapshot({ name, now })).toMatchObject({ sites: planned, planCurrent: false });
  });

  it("speichert nur ID, Beschriftung und Einteilung (ohne Termine) je Baustelle", async () => {
    const extra = sites.map((s) => ({
      ...s,
      street: "Musterweg 1",
      customer: "Muster",
      startDate: "2026-12-16",
    }));
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites: extra }, { name, now });
    expect((await readOfflineSnapshot({ name, now }))?.sites).toEqual(sites);
  });

  it("ersetzt bei jedem Speichern alles (kein Ergänzen)", async () => {
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites }, { name, now });
    clock += 1000;
    await saveOfflineSnapshot({ ownerId: other, firstName: "Otto", sites: sites.slice(1) }, { name, now });
    expect(await readOfflineSnapshot({ name, now })).toEqual({
      ownerId: other,
      firstName: "Otto",
      sites: sites.slice(1),
      savedAt: clock,
      stale: false,
      planCurrent: true,
    });
  });

  it("zeigt nach 14 Tagen keine Baustellen mehr und löscht sie", async () => {
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites }, { name, now });
    clock += OFFLINE_SITES_MAX_AGE_MS;
    expect((await readOfflineSnapshot({ name, now }))?.sites).toEqual(sites);
    clock += 1;
    expect(await readOfflineSnapshot({ name, now })).toMatchObject({
      ownerId: owner,
      sites: [],
      stale: true,
    });
    // Auch beim späteren Lesen (z. B. mit zurückgestellter Uhr) sind sie weg.
    clock -= OFFLINE_SITES_MAX_AGE_MS;
    expect((await readOfflineSnapshot({ name, now }))?.sites).toEqual([]);
  });

  it("Abmelden löscht alles", async () => {
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites }, { name, now });
    await clearOfflineSnapshot({ name });
    expect(await readOfflineSnapshot({ name, now })).toBeNull();
  });

  it("löscht die Daten, wenn eine andere Person angemeldet ist", async () => {
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites }, { name, now });
    expect(await dropOfflineSnapshotOfOthers(owner, { name })).toBe(false);
    expect(await readOfflineSnapshot({ name, now })).not.toBeNull();
    expect(await dropOfflineSnapshotOfOthers(other, { name })).toBe(true);
    expect(await readOfflineSnapshot({ name, now })).toBeNull();
  });

  it("löscht beim Personenwechsel nie die gleichzeitig gespeicherten Daten der neuen Person", async () => {
    await saveOfflineSnapshot({ ownerId: owner, firstName: "Wanda", sites }, { name, now });
    await Promise.all([
      dropOfflineSnapshotOfOthers(other, { name }),
      saveOfflineSnapshot({ ownerId: other, firstName: "Otto", sites }, { name, now }),
    ]);
    expect(await readOfflineSnapshot({ name, now })).toMatchObject({ ownerId: other, firstName: "Otto" });
  });

  it("Vorname ist das erste Wort des Anzeigenamens", () => {
    expect(firstNameOf("Wanda Werkerin")).toBe("Wanda");
    expect(firstNameOf("  Anna  Maria Muster ")).toBe("Anna");
    expect(firstNameOf("")).toBe("");
  });
});
