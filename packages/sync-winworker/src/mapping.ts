import { type ImportEntity, type ImportRow, importRowSchemas } from "@malerhub/shared/winworker-import";
import type { RawRow, RawValue } from "./source/types";

/** Getrimmter Text; leere Werte werden `null`. CHAR-Spalten aus SQL Server sind oft mit Leerzeichen aufgefüllt. */
function text(value: RawValue): string | null {
  if (value === null || value === undefined) return null;
  const s = (value instanceof Date ? value.toISOString() : String(value)).trim();
  return s === "" ? null : s;
}

const TRUE_FLAGS = new Set(["1", "j", "ja", "y", "yes", "true", "wahr"]);
const FALSE_FLAGS = new Set(["0", "n", "nein", "no", "false", "falsch"]);

/** SQL-Server-`bit`, Zahlen oder Texte wie „J“/„N“ → boolean. Unbekannt → `null` (Zeile wird verworfen). */
function flag(value: RawValue): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const s = text(value)?.toLowerCase();
  if (!s) return null;
  if (TRUE_FLAGS.has(s)) return true;
  if (FALSE_FLAGS.has(s)) return false;
  return null;
}

/** PLZ als Zahl gespeichert → führende Null wiederherstellen (01067 statt 1067). */
function postalCode(value: RawValue): string | null {
  return typeof value === "number" ? String(value).padStart(5, "0") : text(value);
}

/** `YYYY-MM-DD`. Der mssql-Treiber liefert `date`-Spalten als UTC-Mitternacht. */
function date(value: RawValue): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  return text(value);
}

/** Zahl aus `number` oder numerischem Text (SQL-Server-`numeric`/`bigint` kommt je nach Treiber als Text). Sonst `null`. */
function quantity(value: RawValue): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const s = text(value);
  if (s === null) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const toCandidate: { [E in ImportEntity]: (r: RawRow) => Record<keyof ImportRow<E>, unknown> } = {
  customers: (r) => ({ externalId: text(r.external_id), name: text(r.name) }),
  sites: (r) => ({
    externalId: text(r.external_id),
    number: text(r.number),
    name: text(r.name),
    street: text(r.street),
    postalCode: postalCode(r.postal_code),
    city: text(r.city),
    customerExternalId: text(r.customer_external_id),
    active: flag(r.active),
    startDate: date(r.start_date),
    endDate: date(r.end_date),
  }),
  employees: (r) => ({
    externalId: text(r.external_id),
    personnelNumber: text(r.personnel_number),
    firstName: text(r.first_name),
    lastName: text(r.last_name),
    active: flag(r.active),
  }),
  materials: (r) => ({
    externalId: text(r.external_id),
    articleNumber: text(r.article_number),
    name: text(r.name),
    unit: text(r.unit),
    active: flag(r.active),
  }),
  assignments: (r) => ({
    externalId: text(r.external_id),
    siteExternalId: text(r.site_external_id),
    employeeExternalId: text(r.employee_external_id),
    startDate: date(r.start_date),
    endDate: date(r.end_date),
  }),
  siteContacts: (r) => ({
    externalId: text(r.external_id),
    siteExternalId: text(r.site_external_id),
    name: text(r.name),
    phone: text(r.phone),
  }),
  siteItems: (r) => ({
    externalId: text(r.external_id),
    siteExternalId: text(r.site_external_id),
    position: text(r.item_position),
    title: text(r.title),
    shortText: text(r.short_text),
    quantity: quantity(r.quantity),
    unit: text(r.unit),
    sortOrder: quantity(r.sort_order),
  }),
  siteMaterials: (r) => ({
    externalId: text(r.external_id),
    siteExternalId: text(r.site_external_id),
    materialExternalId: text(r.material_external_id),
    name: text(r.name),
    quantity: quantity(r.quantity),
    unit: text(r.unit),
  }),
};

export interface MappingResult<E extends ImportEntity> {
  rows: ImportRow<E>[];
  /** Verworfene Zeilen: nur Position und betroffene Felder, nie Inhalte (Personendaten). */
  rejected: { index: number; fields: string[] }[];
}

/** Rohzeilen → Import-Vertrag. Ungültige Zeilen und doppelte externe IDs werden verworfen. */
export function mapRows<E extends ImportEntity>(entity: E, raw: RawRow[]): MappingResult<E> {
  const schema = importRowSchemas[entity];
  const rows: ImportRow<E>[] = [];
  const rejected: MappingResult<E>["rejected"] = [];
  const seen = new Set<string>();

  raw.forEach((r, index) => {
    const result = schema.safeParse(toCandidate[entity](r));
    if (!result.success) {
      rejected.push({ index, fields: [...new Set(result.error.issues.map((i) => i.path.join(".")))] });
      return;
    }
    const row = result.data as ImportRow<E>;
    if (seen.has(row.externalId)) {
      rejected.push({ index, fields: ["externalId (doppelt)"] });
      return;
    }
    seen.add(row.externalId);
    rows.push(row);
  });

  return { rows, rejected };
}
