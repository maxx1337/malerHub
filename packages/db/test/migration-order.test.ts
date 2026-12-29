/**
 * Drizzle (bis 1.0) vergleicht nur mit dem Zeitpunkt der zuletzt angewendeten Migration und überspringt ältere ohne
 * Meldung. Hier: Das Journal im Repo ist aufsteigend, und eine Datenbank, bei der etwas übersprungen würde, wird abgelehnt.
 */
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migratePgliteDb, openPglite } from "../src/admin";
import { checkMigrationOrder, MigrationOrderError } from "../src/migration-order";

const journal: { entries: { when: number; tag: string }[] } = JSON.parse(
  readFileSync(new URL("../migrations/meta/_journal.json", import.meta.url), "utf8"),
);

it("Migrationen im Repo sind zeitlich streng aufsteigend", () => {
  // Schlägt das nach einem Rebase fehl: eigene Migration löschen und mit `pnpm db:generate` neu erzeugen.
  const late = journal.entries.filter(
    (entry, i) => i > 0 && entry.when <= (journal.entries[i - 1]?.when ?? 0),
  );
  expect(late.map((entry) => entry.tag)).toEqual([]);
});

describe("checkMigrationOrder", () => {
  const local = [
    { when: 10, tag: "a" },
    { when: 20, tag: "b" },
    { when: 30, tag: "c" },
  ];
  it("lässt neue, aktuelle und zurückliegende Datenbanken zu", () => {
    expect(() => checkMigrationOrder(local, [])).not.toThrow();
    expect(() => checkMigrationOrder(local, [10])).not.toThrow();
    expect(() => checkMigrationOrder(local, [10, 20, 30])).not.toThrow();
  });
  it("lässt einen älteren Stand auf einer neueren Datenbank zu (Zurücknehmen)", () => {
    expect(() => checkMigrationOrder(local, [10, 20, 30, 40])).not.toThrow();
  });
  it("lehnt ab, wenn Drizzle eine Migration überspringen würde, und nennt sie", () => {
    expect(() => checkMigrationOrder(local, [10, 30])).toThrow(/übersprungen: b/);
    expect(() => checkMigrationOrder(local, [10, 25])).toThrow(MigrationOrderError);
  });
  it("lehnt eine Datenbank mit fremden Migrationen ab, solange eigene offen sind", () => {
    expect(() => checkMigrationOrder(local, [10, 20, 25])).toThrow(/anderen Stand/);
  });
});

describe("Migrieren einer echten Datenbank", () => {
  let database: Awaited<ReturnType<typeof openPglite>>;
  beforeAll(async () => {
    database = await openPglite();
    await migratePgliteDb(database.db);
  });
  afterAll(() => database.close());

  it("bricht ab, statt eine fehlende Migration zu überspringen", async () => {
    await expect(migratePgliteDb(database.db)).resolves.toBeUndefined();
    const missing = journal.entries.at(-2);
    await database.db.execute(
      sql`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${missing?.when}`,
    );
    await expect(migratePgliteDb(database.db)).rejects.toThrow(missing?.tag);
  });
});
