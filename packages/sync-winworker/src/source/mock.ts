import type { ImportEntity } from "@malerhub/shared/winworker-import";
import type { RawRow, WinWorkerSource } from "./types";

/**
 * Erfundene Stammdaten im Rohformat (wie nach den SQL-Aliassen), deterministisch.
 * Enthält bewusst typische Eigenheiten von SQL Server: mit Leerzeichen aufgefüllte CHAR-Werte,
 * `bit` als Zahl, `date` als Date-Objekt, leere Texte. Keine echten Daten.
 */
const FIRST_NAMES = ["Alex", "Kim", "Sam", "Robin", "Jona", "Mika", "Noah", "Lea", "Toni", "Charlie"];
const LAST_NAMES = ["Muster", "Beispiel", "Probe", "Testmann", "Demo", "Fiktiv", "Platzhalter"];
const CITIES = [
  ["Musterstadt", "12345"],
  ["Beispielhausen", "23456"],
  ["Testdorf", "34567"],
] as const;
const MATERIALS = [
  ["Dispersionsfarbe weiß 12,5 l", "Eimer"],
  ["Tiefgrund LF 10 l", "Kanister"],
  ["Malerkrepp 30 mm", "Rolle"],
  ["Abdeckfolie 4 x 5 m", "Stück"],
  ["Spachtelmasse 5 kg", "Sack"],
  ["Lackrolle 10 cm", "Stück"],
] as const;

const pick = <T>(list: readonly T[], i: number): T => list[i % list.length] as T;
const day = (offset: number) => new Date(Date.UTC(2026, 0, 1 + offset));

function customers(): RawRow[] {
  return Array.from({ length: 8 }, (_, i) => ({
    external_id: `K${1000 + i}`,
    name:
      i % 3 === 0
        ? `Hausverwaltung ${pick(LAST_NAMES, i)} GmbH`
        : `${pick(LAST_NAMES, i)}, ${pick(FIRST_NAMES, i)}`,
  }));
}

function sites(): RawRow[] {
  return Array.from({ length: 12 }, (_, i) => {
    const [city, postalCode] = pick(CITIES, i);
    return {
      external_id: `B${2000 + i}`,
      number: `2026-${String(i + 1).padStart(3, "0")}      `, // CHAR(14)
      name: `${pick(["Treppenhaus", "Fassade", "Wohnung", "Büro"], i)} ${pick(LAST_NAMES, i)}`,
      street: `Musterweg ${i + 1}`,
      postal_code: postalCode,
      city,
      customer_external_id: `K${1000 + (i % 8)}`,
      active: i < 10 ? 1 : 0,
      start_date: day(i * 7),
      end_date: i % 4 === 0 ? null : day(i * 7 + 14),
    };
  });
}

function employees(): RawRow[] {
  return Array.from({ length: 20 }, (_, i) => ({
    external_id: `M${300 + i}`,
    personnel_number: String(300 + i),
    first_name: pick(FIRST_NAMES, i),
    last_name: pick(LAST_NAMES, i + 3),
    active: true,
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

const GENERATORS: Record<ImportEntity, () => RawRow[]> = { customers, sites, employees, materials };

export function createMockSource(): WinWorkerSource {
  return {
    read: async (entity) => GENERATORS[entity](),
    close: async () => {},
  };
}
