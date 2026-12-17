import type { ImportRow } from "./winworker-import";

/**
 * Erfundene Stammdaten für Demo und Mock-Sync. Dieselben Daten nutzen `pnpm db:demo`
 * (`packages/db/src/demo.ts`) und die Mock-Quelle des Sync-Dienstes: Ein Mock-Lauf nach dem
 * Laden der Demo ändert daher nichts und setzt keine Demo-Baustellen inaktiv.
 * Alle Namen, Adressen und Orte sind ausgedacht. Niemals echte Daten.
 */

export const DEMO_CUSTOMERS: ImportRow<"customers">[] = [
  { externalId: "K1000", name: "Hausverwaltung Lindenhof GmbH" },
  { externalId: "K1001", name: "Wohnungsbau Musterstadt eG" },
  { externalId: "K1002", name: "Kaiser, Martina" },
  { externalId: "K1003", name: "Praxis Dr. Beispiel" },
  { externalId: "K1004", name: "Autohaus Probefahrt GmbH" },
  { externalId: "K1005", name: "Schulz, Thomas und Petra" },
  { externalId: "K1006", name: "Gemeinde Testdorf" },
  { externalId: "K1007", name: "Hotel Zum Platzhalter" },
  { externalId: "K1008", name: "Yilmaz, Deniz" },
  { externalId: "K1009", name: "Kita Regenbogen e. V." },
];

/** Tag + n Tage, `YYYY-MM-DD`. */
function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

interface SiteTemplate {
  externalId: string;
  number: string;
  name: string;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  customerExternalId: string | null;
  active: boolean;
  /** Start/Ende relativ zu heute (Tage); `null` = ohne Datum. */
  start: number | null;
  end: number | null;
}

const SITE_TEMPLATES: SiteTemplate[] = [
  // Laufende Baustellen
  {
    externalId: "B2000",
    number: "2026-101",
    name: "Treppenhaus Lindenstraße 4 streichen",
    street: "Lindenstraße 4",
    postalCode: "12345",
    city: "Musterstadt",
    customerExternalId: "K1000",
    active: true,
    start: -10,
    end: 4,
  },
  {
    externalId: "B2001",
    number: "2026-102",
    name: "Fassade Mehrfamilienhaus",
    street: "Am Musterpark 17",
    postalCode: "12345",
    city: "Musterstadt",
    customerExternalId: "K1001",
    active: true,
    start: -21,
    end: 9,
  },
  {
    externalId: "B2002",
    number: "2026-103",
    name: "Wohnung Kaiser tapezieren",
    street: "Birkenweg 8",
    postalCode: "23456",
    city: "Beispielhausen",
    customerExternalId: "K1002",
    active: true,
    start: -3,
    end: 2,
  },
  {
    externalId: "B2003",
    number: "2026-104",
    name: "Praxisräume renovieren",
    street: "Hauptstraße 52",
    postalCode: "12345",
    city: "Musterstadt",
    customerExternalId: "K1003",
    active: true,
    start: -6,
    end: 8,
  },
  {
    externalId: "B2004",
    number: "2026-105",
    name: "Ausstellungshalle Bodenbeschichtung",
    street: "Gewerbering 3",
    postalCode: "34567",
    city: "Testdorf",
    customerExternalId: "K1004",
    active: true,
    start: -1,
    end: 12,
  },
  {
    externalId: "B2005",
    number: "2026-106",
    name: "Turnhalle Grundschule",
    street: "Schulweg 1",
    postalCode: "34567",
    city: "Testdorf",
    customerExternalId: "K1006",
    active: true,
    start: -14,
    end: null,
  },
  // Geplant
  {
    externalId: "B2006",
    number: "2026-107",
    name: "Hotelzimmer 1. OG streichen",
    street: "Seeufer 2",
    postalCode: "23456",
    city: "Beispielhausen",
    customerExternalId: "K1007",
    active: true,
    start: 7,
    end: 18,
  },
  {
    externalId: "B2007",
    number: "2026-108",
    name: "Einfamilienhaus Schulz innen",
    street: "Ahornallee 21",
    postalCode: "12346",
    city: "Musterstadt",
    customerExternalId: "K1005",
    active: true,
    start: 14,
    end: 24,
  },
  {
    externalId: "B2008",
    number: "2026-109",
    name: "Gruppenräume Kita",
    street: "Sonnenweg 5",
    postalCode: "23456",
    city: "Beispielhausen",
    customerExternalId: "K1009",
    active: true,
    start: 28,
    end: 35,
  },
  {
    externalId: "B2009",
    number: "2026-110",
    name: "Wasserschaden Küche Yilmaz",
    street: "Kastanienhof 9",
    postalCode: "12345",
    city: "Musterstadt",
    customerExternalId: "K1008",
    active: true,
    start: 2,
    end: 5,
  },
  // Ohne Adresse und Termin (Kleinaufträge, Lager)
  {
    externalId: "B2010",
    number: "2026-111",
    name: "Kleinaufträge Hausverwaltung",
    street: null,
    postalCode: null,
    city: null,
    customerExternalId: "K1000",
    active: true,
    start: null,
    end: null,
  },
  // Abgeschlossen
  {
    externalId: "B2011",
    number: "2026-090",
    name: "Bürotrakt Gemeinde lackieren",
    street: "Rathausplatz 1",
    postalCode: "34567",
    city: "Testdorf",
    customerExternalId: "K1006",
    active: false,
    start: -60,
    end: -40,
  },
  {
    externalId: "B2012",
    number: "2026-091",
    name: "Tiefgarage Markierungen",
    street: "Am Musterpark 17",
    postalCode: "12345",
    city: "Musterstadt",
    customerExternalId: "K1001",
    active: false,
    start: -45,
    end: -38,
  },
];

/** Baustellen mit Terminen relativ zu `today` (`YYYY-MM-DD`). */
export function demoSites(today: string): ImportRow<"sites">[] {
  return SITE_TEMPLATES.map(({ start, end, ...site }) => ({
    ...site,
    startDate: start === null ? null : addDays(today, start),
    endDate: end === null ? null : addDays(today, end),
  }));
}

export interface DemoEmployee {
  externalId: string;
  personnelNumber: string;
  firstName: string;
  lastName: string;
  active: boolean;
}

/** Mitarbeitende der Baustelle (in der Demo zugleich App-Konten mit Rolle `worker`). */
export const DEMO_EMPLOYEES: DemoEmployee[] = [
  ["Jonas", "Becker"],
  ["Lena", "Hoffmann"],
  ["Murat", "Kaya"],
  ["Sven", "Krüger"],
  ["Anna", "Wolf"],
  ["Piotr", "Nowak"],
  ["Tim", "Schröder"],
  ["Laura", "Neumann"],
  ["Kevin", "Braun"],
  ["Elif", "Demir"],
  ["Marco", "Lange"],
  ["Sarah", "Vogel"],
  ["Dennis", "Fuchs"],
  ["Nina", "Keller"],
  ["Felix", "Busch"],
].map(([firstName, lastName], i) => ({
  externalId: `M${300 + i}`,
  personnelNumber: String(300 + i),
  firstName: firstName as string,
  lastName: lastName as string,
  // Eine Person ist ausgeschieden (in der App gesperrt).
  active: i !== 14,
}));
