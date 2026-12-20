import { DEMO_CUSTOMERS, DEMO_EMPLOYEES, demoSites } from "@malerhub/shared/demo-data";
import { IMPORT_ENTITIES } from "@malerhub/shared/winworker-import";
import { describe, expect, it } from "vitest";
import { mapRows } from "./mapping";
import { createMockSource } from "./source/mock";

describe("mapRows", () => {
  it("normalisiert SQL-Server-Eigenheiten (CHAR-Auffüllung, bit, date, leere Texte)", () => {
    const { rows, rejected } = mapRows("sites", [
      {
        external_id: " B1 ",
        number: "2026-001      ",
        name: "Fassade",
        street: "",
        postal_code: 1067,
        city: "Musterstadt",
        customer_external_id: null,
        active: 1,
        start_date: new Date(Date.UTC(2026, 2, 5)),
        end_date: null,
      },
    ]);
    expect(rejected).toEqual([]);
    expect(rows).toEqual([
      {
        externalId: "B1",
        number: "2026-001",
        name: "Fassade",
        street: null,
        postalCode: "01067",
        city: "Musterstadt",
        customerExternalId: null,
        active: true,
        startDate: "2026-03-05",
        endDate: null,
      },
    ]);
  });

  it.each([
    ["J", true],
    ["n", false],
    [0, false],
    [true, true],
  ])("Kennzeichen %j → %j", (active, expected) => {
    const { rows } = mapRows("materials", [
      { external_id: "A1", article_number: "1", name: "Farbe", unit: null, active },
    ]);
    expect(rows[0]?.active).toBe(expected);
  });

  it("verwirft ungültige und doppelte Zeilen und meldet nur Position und Feldnamen", () => {
    const { rows, rejected } = mapRows("employees", [
      { external_id: "M1", personnel_number: null, first_name: "Kim", last_name: "Muster", active: 1 },
      {
        external_id: "M2",
        personnel_number: null,
        first_name: "   ",
        last_name: "Geheimname",
        active: "vielleicht",
      },
      { external_id: "M1", personnel_number: null, first_name: "Kim", last_name: "Muster", active: 1 },
    ]);
    expect(rows.map((r) => r.externalId)).toEqual(["M1"]);
    expect(rejected).toEqual([
      { index: 1, fields: ["firstName", "active"] },
      { index: 2, fields: ["externalId (doppelt)"] },
    ]);
    expect(JSON.stringify(rejected)).not.toContain("Geheimname");
  });

  it("liest nur Felder aus dem Vertrag (zusätzliche Spalten werden ignoriert)", () => {
    const { rows } = mapRows("customers", [
      { external_id: "K1", name: "Muster", phone: "0123", birthday: "x" },
    ]);
    expect(rows).toEqual([{ externalId: "K1", name: "Muster" }]);
  });

  it("Einteilung, Ansprechpartner, Leistungen und Material werden aus Rohzeilen abgebildet", () => {
    expect(
      mapRows("assignments", [
        {
          external_id: 7,
          site_external_id: 2000,
          employee_external_id: 300,
          start_date: new Date(Date.UTC(2026, 11, 21)),
          end_date: new Date(Date.UTC(2026, 11, 21)),
          price: 1,
        },
      ]).rows,
    ).toEqual([
      {
        externalId: "7",
        siteExternalId: "2000",
        employeeExternalId: "300",
        startDate: "2026-12-21",
        endDate: "2026-12-21",
      },
    ]);
    expect(
      mapRows("siteContacts", [
        { external_id: "2000:5", site_external_id: 2000, name: "Kim Muster", phone: "", email: "x@y.z" },
      ]).rows,
    ).toEqual([{ externalId: "2000:5", siteExternalId: "2000", name: "Kim Muster", phone: null }]);
    expect(
      mapRows("siteItems", [
        {
          external_id: 201122,
          site_external_id: 2000,
          item_position: "01.2                 ",
          title: null,
          short_text: " Putz ausbessern ",
          quantity: "15.50",
          unit: "m²",
          sort_order: "3",
        },
      ]).rows,
    ).toEqual([
      {
        externalId: "201122",
        siteExternalId: "2000",
        position: "01.2",
        title: null,
        shortText: "Putz ausbessern",
        quantity: 15.5,
        unit: "m²",
        sortOrder: 3,
      },
    ]);
    expect(
      mapRows("siteMaterials", [
        {
          external_id: "2000:A1:Eimer",
          site_external_id: 2000,
          material_external_id: null,
          name: "Farbe",
          quantity: 2,
          unit: "",
        },
      ]).rows,
    ).toEqual([
      {
        externalId: "2000:A1:Eimer",
        siteExternalId: "2000",
        materialExternalId: null,
        name: "Farbe",
        quantity: 2,
        unit: null,
      },
    ]);
  });

  it("Leistung ohne Kurztext wird verworfen, ohne Inhalte zu melden", () => {
    const { rows, rejected } = mapRows("siteItems", [
      {
        external_id: 1,
        site_external_id: 1,
        item_position: "01",
        short_text: "  ",
        quantity: 1,
        sort_order: 0,
      },
    ]);
    expect(rows).toEqual([]);
    expect(rejected).toEqual([{ index: 0, fields: ["shortText"] }]);
  });

  it("Mock-Daten sind vollständig gültig", async () => {
    const source = createMockSource();
    for (const entity of IMPORT_ENTITIES) {
      const raw = await source.read(entity);
      expect(raw.length).toBeGreaterThan(0);
      expect(mapRows(entity, raw).rejected).toEqual([]);
    }
  });

  it("Mock-Daten entsprechen nach dem Mapping den Demo-Stammdaten (ein Mock-Lauf ändert die Demo nicht)", async () => {
    // 23:30 UTC ist in Berlin schon der nächste Tag.
    const source = createMockSource(() => new Date("2026-12-16T23:30:00Z"));
    expect(mapRows("customers", await source.read("customers")).rows).toEqual(DEMO_CUSTOMERS);
    expect(mapRows("sites", await source.read("sites")).rows).toEqual(demoSites("2026-12-17"));
    expect(mapRows("employees", await source.read("employees")).rows).toEqual(DEMO_EMPLOYEES);
  });
});
