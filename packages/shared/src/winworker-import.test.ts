import { describe, expect, it } from "vitest";
import { importBatchSchema } from "./winworker-import";

const RUN_ID = "0b7c6f3e-8a1d-4c55-9d1e-2f0a9b8c7d6e";
const employee = {
  externalId: "M1",
  personnelNumber: null,
  firstName: "Kim",
  lastName: "Muster",
  active: true,
};

describe("importBatchSchema", () => {
  it("akzeptiert einen gültigen Block", () => {
    const batch = { runId: RUN_ID, entity: "employees", chunk: { index: 0, total: 1 }, rows: [employee] };
    expect(importBatchSchema.parse(batch)).toEqual(batch);
  });

  it("lehnt unbekannte Felder ab (Datensparsamkeit)", () => {
    const batch = {
      runId: RUN_ID,
      entity: "employees",
      chunk: { index: 0, total: 1 },
      rows: [{ ...employee, birthday: "1990-01-01" }],
    };
    expect(importBatchSchema.safeParse(batch).success).toBe(false);
  });

  it("lehnt Zeilen der falschen Entität und ungültige Blocknummern ab", () => {
    expect(
      importBatchSchema.safeParse({
        runId: RUN_ID,
        entity: "materials",
        chunk: { index: 0, total: 1 },
        rows: [employee],
      }).success,
    ).toBe(false);
    expect(
      importBatchSchema.safeParse({
        runId: RUN_ID,
        entity: "employees",
        chunk: { index: 1, total: 1 },
        rows: [],
      }).success,
    ).toBe(false);
  });
});
