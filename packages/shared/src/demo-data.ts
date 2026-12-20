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

const isWeekday = (day: string) => {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6;
};

/** Wer arbeitet auf welcher Baustelle (Index in `DEMO_EMPLOYEES`). */
const DEMO_CREWS: Record<string, number[]> = {
  B2000: [0, 1, 2],
  B2001: [3, 4, 5, 6],
  B2002: [7],
  B2003: [8, 9],
  B2004: [10, 11],
  B2005: [12, 13],
  B2006: [3, 4],
  B2009: [0, 2],
};

/** Ende der Einteilung für Baustellen ohne Enddatum (Tage nach heute). */
const DEMO_ASSIGNMENT_OPEN_END = 14;
/** Gleiches Zeitfenster wie im Sync-Dienst: heute −7 bis heute +28 Tage. */
const DEMO_ASSIGNMENT_WINDOW = { from: -7, to: 28 } as const;

/**
 * Einteilung (Werktage) im Zeitfenster des Sync-Dienstes, nur für Baustellen mit Termin und nur
 * aktive Mitarbeitende. Relativ zu `today` (`YYYY-MM-DD`).
 */
export function demoAssignments(today: string): ImportRow<"assignments">[] {
  const rows: ImportRow<"assignments">[] = [];
  for (const site of SITE_TEMPLATES) {
    const crew = DEMO_CREWS[site.externalId];
    if (!crew || site.start === null) continue;
    const first = Math.max(site.start, DEMO_ASSIGNMENT_WINDOW.from);
    const last = Math.min(site.end ?? DEMO_ASSIGNMENT_OPEN_END, DEMO_ASSIGNMENT_WINDOW.to);
    for (let offset = first; offset <= last; offset++) {
      const day = addDays(today, offset);
      if (!isWeekday(day)) continue;
      for (const index of crew) {
        const employee = DEMO_EMPLOYEES[index];
        if (!employee?.active) continue;
        rows.push({
          externalId: `E-${site.externalId}-${employee.externalId}-${day}`,
          siteExternalId: site.externalId,
          employeeExternalId: employee.externalId,
          startDate: day,
          endDate: day,
        });
      }
    }
  }
  return rows;
}

/** Ansprechpartner der Baustelle (erfundene Namen und Nummern). */
export const DEMO_SITE_CONTACTS: ImportRow<"siteContacts">[] = [
  { externalId: "B2000:1", siteExternalId: "B2000", name: "Petra Lindner", phone: "01234 567801" },
  { externalId: "B2001:1", siteExternalId: "B2001", name: "Hans Roth", phone: "01234 567802" },
  { externalId: "B2003:1", siteExternalId: "B2003", name: "Dr. Beispiel", phone: null },
  { externalId: "B2005:1", siteExternalId: "B2005", name: "Heike Sommer", phone: "01234 567803" },
];

type DemoItem = [position: string, shortText: string, quantity: number | null, unit: string | null];
/** Leistungen je Baustelle, gegliedert nach Titeln (ohne Preise). */
const DEMO_ITEMS: Record<string, { title: string; items: DemoItem[] }[]> = {
  B2000: [
    {
      title: "Vorbereitende Arbeiten",
      items: [
        ["01.1", "Boden und Treppenstufen abdecken", 120, "m²"],
        ["01.2", "Risse und Löcher spachteln", 15, "m²"],
        ["01.3", "Untergrund grundieren", 210, "m²"],
      ],
    },
    {
      title: "Anstricharbeiten",
      items: [
        ["02.1", "Wände und Decken, Dispersionsfarbe weiß, 2 Anstriche", 210, "m²"],
        ["02.2", "Geländer lackieren", 38, "m"],
        ["02.3", "Türzargen lackieren", 12, "Stück"],
      ],
    },
  ],
  B2002: [
    {
      title: "Tapezierarbeiten",
      items: [
        ["01.1", "Alttapete entfernen", 85, "m²"],
        ["01.2", "Raufaser tapezieren", 85, "m²"],
        ["01.3", "Tapete streichen, 2 Anstriche", 85, "m²"],
      ],
    },
  ],
  B2003: [
    {
      title: "Wandflächen",
      items: [
        ["01.1", "Wandflächen spachteln und schleifen", 140, "m²"],
        ["01.2", "Wandflächen streichen, abwaschbar", 140, "m²"],
      ],
    },
    {
      title: "Türen und Zargen",
      items: [
        ["02.1", "Türblätter lackieren", 9, "Stück"],
        ["02.2", "Zargen lackieren", 9, "Stück"],
      ],
    },
  ],
};

/** Leistungen der Demo-Baustellen im Format des Import-Vertrags. */
export function demoSiteItems(): ImportRow<"siteItems">[] {
  const rows: ImportRow<"siteItems">[] = [];
  for (const [siteExternalId, groups] of Object.entries(DEMO_ITEMS)) {
    let sortOrder = 0;
    for (const group of groups) {
      for (const [position, shortText, quantity, unit] of group.items) {
        rows.push({
          externalId: `L-${siteExternalId}-${position}`,
          siteExternalId,
          position,
          title: group.title,
          shortText,
          quantity,
          unit,
          sortOrder: sortOrder++,
        });
      }
    }
  }
  return rows;
}

/** Material der Demo-Baustellen; Artikel `A5000…` stammen aus der Mock-Quelle des Sync-Dienstes. */
export const DEMO_SITE_MATERIALS: ImportRow<"siteMaterials">[] = [
  {
    externalId: "B2000:A5000",
    siteExternalId: "B2000",
    materialExternalId: "A5000",
    name: "Dispersionsfarbe weiß 12,5 l",
    quantity: 6,
    unit: "Eimer",
  },
  {
    externalId: "B2000:A5001",
    siteExternalId: "B2000",
    materialExternalId: "A5001",
    name: "Tiefgrund LF 10 l",
    quantity: 3,
    unit: "Kanister",
  },
  {
    externalId: "B2000:A5002",
    siteExternalId: "B2000",
    materialExternalId: "A5002",
    name: "Malerkrepp 30 mm",
    quantity: 10,
    unit: "Rolle",
  },
  {
    externalId: "B2000:t1",
    siteExternalId: "B2000",
    materialExternalId: null,
    name: "Treppenlack seidenmatt 2,5 l",
    quantity: 4,
    unit: "Dose",
  },
  {
    externalId: "B2002:A5004",
    siteExternalId: "B2002",
    materialExternalId: "A5004",
    name: "Spachtelmasse 5 kg",
    quantity: 2,
    unit: "Sack",
  },
  {
    externalId: "B2002:t1",
    siteExternalId: "B2002",
    materialExternalId: null,
    name: "Raufaser Rolle 33 m",
    quantity: 9,
    unit: "Rolle",
  },
  {
    externalId: "B2003:A5000",
    siteExternalId: "B2003",
    materialExternalId: "A5000",
    name: "Dispersionsfarbe weiß 12,5 l",
    quantity: 8,
    unit: "Eimer",
  },
];
