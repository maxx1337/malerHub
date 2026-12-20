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

  it("akzeptiert die Entitäten aus Vertrag v1.1 und lehnt Preise und Zusatzfelder ab", () => {
    const base = { runId: RUN_ID, chunk: { index: 0, total: 1 } };
    const assignment = {
      externalId: "E1",
      siteExternalId: "P1",
      employeeExternalId: "M1",
      startDate: "2026-12-21",
      endDate: "2026-12-21",
    };
    const item = {
      externalId: "I1",
      siteExternalId: "P1",
      position: "01.2",
      title: null,
      shortText: "Putz ausbessern",
      quantity: 15.5,
      unit: "m²",
      sortOrder: 3,
    };
    const contact = { externalId: "P1:7", siteExternalId: "P1", name: "Kim Muster", phone: null };
    const material = {
      externalId: "P1:A1",
      siteExternalId: "P1",
      materialExternalId: null,
      name: "Putzgrund",
      quantity: 2,
      unit: "L",
    };
    for (const [entity, row] of [
      ["assignments", assignment],
      ["siteItems", item],
      ["siteContacts", contact],
      ["siteMaterials", material],
    ] as const) {
      expect(importBatchSchema.safeParse({ ...base, entity, rows: [row] }).success).toBe(true);
      expect(importBatchSchema.safeParse({ ...base, entity, rows: [] }).success).toBe(true);
      expect(importBatchSchema.safeParse({ ...base, entity, rows: [{ ...row, price: 1 }] }).success).toBe(
        false,
      );
    }
    expect(
      importBatchSchema.safeParse({
        ...base,
        entity: "assignments",
        rows: [{ ...assignment, startDate: "21.12.2026" }],
      }).success,
    ).toBe(false);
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
