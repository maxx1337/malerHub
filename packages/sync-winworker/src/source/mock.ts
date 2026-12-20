import {
  DEMO_CUSTOMERS,
  DEMO_EMPLOYEES,
  DEMO_SITE_CONTACTS,
  DEMO_SITE_MATERIALS,
  demoAssignments,
  demoSiteItems,
  demoSites,
} from "@malerhub/shared/demo-data";
import type { ImportEntity } from "@malerhub/shared/winworker-import";
import type { RawRow, WinWorkerSource } from "./types";

/**
 * Erfundene Stammdaten im Rohformat (wie nach den SQL-Aliassen), deterministisch je Tag.
 * Kunden, Baustellen und Mitarbeitende kommen aus `@malerhub/shared/demo-data` (wie `pnpm db:demo`).
 * Enthält bewusst typische Eigenheiten von SQL Server: mit Leerzeichen aufgefüllte CHAR-Werte,
 * `bit` als Zahl, `date` als Date-Objekt, leere Texte, „J“/„N“. Keine echten Daten.
 */
const MATERIALS = [
  ["Dispersionsfarbe weiß 12,5 l", "Eimer"],
  ["Tiefgrund LF 10 l", "Kanister"],
  ["Malerkrepp 30 mm", "Rolle"],
  ["Abdeckfolie 4 x 5 m", "Stück"],
  ["Spachtelmasse 5 kg", "Sack"],
  ["Lackrolle 10 cm", "Stück"],
] as const;

const pick = <T>(list: readonly T[], i: number): T => list[i % list.length] as T;
const asSqlDate = (day: string | null) => (day === null ? null : new Date(`${day}T00:00:00Z`));
/** Heutiger Kalendertag in deutscher Zeit. */
const berlinDay = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(now);

function customers(): RawRow[] {
  return DEMO_CUSTOMERS.map((c) => ({ external_id: c.externalId, name: c.name }));
}

function sites(today: string): RawRow[] {
  return demoSites(today).map((s) => ({
    external_id: s.externalId,
    number: s.number.padEnd(14, " "), // CHAR(14)
    name: s.name,
    street: s.street ?? "",
    postal_code: s.postalCode,
    city: s.city ?? "",
    customer_external_id: s.customerExternalId,
    active: s.active ? 1 : 0,
    start_date: asSqlDate(s.startDate),
    end_date: asSqlDate(s.endDate),
  }));
}

function employees(): RawRow[] {
  return DEMO_EMPLOYEES.map((e) => ({
    external_id: e.externalId,
    personnel_number: e.personnelNumber,
    first_name: e.firstName,
    last_name: e.lastName,
    active: e.active,
  }));
}

function materials(): RawRow[] {
  return Array.from({ length: 30 }, (_, i) => {
    const [name, unit] = pick(MATERIALS, i);
    return {
      external_id: `A${5000 + i}`,
      article_number: `ART-${5000 + i}`,
      name: i < MATERIALS.length ? name : `${name} (Variante ${i})`,
      unit: i % 10 === 9 ? "" : unit,
      active: i % 15 === 14 ? "N" : "J",
    };
  });
}

function assignments(today: string): RawRow[] {
  return demoAssignments(today).map((a) => ({
    external_id: a.externalId,
    site_external_id: a.siteExternalId,
    employee_external_id: a.employeeExternalId,
    start_date: asSqlDate(a.startDate),
    end_date: asSqlDate(a.endDate),
  }));
}

function siteContacts(): RawRow[] {
  return DEMO_SITE_CONTACTS.map((c) => ({
    external_id: c.externalId,
    site_external_id: c.siteExternalId,
    name: c.name,
    phone: c.phone ?? "",
  }));
}

function siteItems(): RawRow[] {
  return demoSiteItems().map((i) => ({
    external_id: i.externalId,
    site_external_id: i.siteExternalId,
    item_position: i.position.padEnd(20, " "), // CHAR
    title: i.title,
    short_text: i.shortText,
    quantity: i.quantity === null ? null : String(i.quantity), // numeric kommt je nach Treiber als Text
    unit: i.unit ?? "",
    sort_order: i.sortOrder,
  }));
}

function siteMaterials(): RawRow[] {
  return DEMO_SITE_MATERIALS.map((m) => ({
    external_id: m.externalId,
    site_external_id: m.siteExternalId,
    material_external_id: m.materialExternalId,
    name: m.name,
    quantity: m.quantity,
    unit: m.unit ?? "",
  }));
}

export function createMockSource(now: () => Date = () => new Date()): WinWorkerSource {
  const generators: Record<ImportEntity, () => RawRow[]> = {
    customers,
    sites: () => sites(berlinDay(now())),
    employees,
    materials,
    assignments: () => assignments(berlinDay(now())),
    siteContacts,
    siteItems,
    siteMaterials,
  };
  return {
    read: async (entity) => generators[entity](),
    close: async () => {},
  };
}
