import { z } from "zod";

/**
 * Vertrag zwischen Sync-Dienst (Büro) und Import-API (Cloud), Version 1 (seit v1.1 additiv erweitert).
 *
 * - Jeder Lauf schickt pro Entität einen **vollständigen Schnappschuss**, aufgeteilt in Blöcke.
 *   Die Import-API schreibt nur in Staging-Tabellen; erst wenn alle Blöcke eines Laufs da sind,
 *   gilt der Schnappschuss (fehlende Datensätze = in WinWorker gelöscht/inaktiv).
 * - **Datensparsamkeit:** nur Felder, die die App braucht. Neue Felder mit Personenbezug nur
 *   nach Rücksprache (AGENTS.md, docs/privacy.md).
 * - Der Mandant ergibt sich aus dem API-Key, nie aus dem Inhalt.
 * - **Seit Vertrag v1.1 optional pro Lauf:** `assignments`, `siteContacts`, `siteItems`, `siteMaterials`
 *   (`OPTIONAL_IMPORT_ENTITIES`). Alte Sync-Dienste schicken sie nicht; die App behält dann den alten Stand.
 *   Ausrollen: erst die App, dann der Sync-Dienst (eine ältere App lehnt unbekannte Entitäten mit 400 ab).
 *   Bestehende Entitäten und Felder bleiben unverändert.
 */
export const WINWORKER_IMPORT_PATH = "/api/import/winworker/v1";
export const WINWORKER_IMPORT_MAX_ROWS = 500;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable();
/** Datum ohne Uhrzeit, `YYYY-MM-DD`. */
const isoDate = z.iso.date().nullable();
const externalId = text(64);

export const importCustomerSchema = z.strictObject({
  externalId,
  name: text(200),
});

export const importSiteSchema = z.strictObject({
  externalId,
  /** Baustellen-/Auftragsnummer, wie sie im Büro genannt wird. */
  number: text(64),
  name: text(200),
  street: optionalText(200),
  postalCode: optionalText(10),
  city: optionalText(100),
  customerExternalId: externalId.nullable(),
  active: z.boolean(),
  startDate: isoDate,
  endDate: isoDate,
});

/** Bewusst minimal: keine Kontaktdaten, kein Geburtsdatum, keine Lohn-/Personaldaten. */
export const importEmployeeSchema = z.strictObject({
  externalId,
  personnelNumber: optionalText(32),
  firstName: text(100),
  lastName: text(100),
  active: z.boolean(),
});

export const importMaterialSchema = z.strictObject({
  externalId,
  articleNumber: text(64),
  name: text(300),
  unit: optionalText(20),
  active: z.boolean(),
});

/** Tag ohne Uhrzeit (Pflichtfeld). */
const isoDay = z.iso.date();
/** Menge wie in WinWorker (Dezimalzahl), `null` = nicht angegeben. */
const quantity = z.number().finite().min(0).max(1_000_000_000).nullable();

/**
 * Seit v1.1: Einteilung (wer ist wann auf welcher Baustelle). Nur Verweise und Tage, keine Uhrzeiten,
 * keine Stunden. Zeitfenster und Filter legt der Sync fest (heute −7 bis +28 Tage, laufende Baustellen).
 */
export const importAssignmentSchema = z.strictObject({
  externalId,
  siteExternalId: externalId,
  employeeExternalId: externalId,
  startDate: isoDay,
  endDate: isoDay,
});

/** Seit v1.1: Ansprechpartner der Baustelle, nur Name und eine Telefonnummer (Mobil, sonst Festnetz). */
export const importSiteContactSchema = z.strictObject({
  externalId,
  siteExternalId: externalId,
  name: text(200),
  phone: optionalText(40),
});

/** Seit v1.1: Leistung (Position des erteilten Auftrags). Keine Preise, kein Langtext. */
export const importSiteItemSchema = z.strictObject({
  externalId,
  siteExternalId: externalId,
  /** Ordnungszahl, z. B. `01.2`. */
  position: text(32),
  /** Titel der Gliederung, z. B. „Vorbereitende Arbeiten“. */
  title: optionalText(200),
  shortText: text(300),
  quantity,
  unit: optionalText(20),
  sortOrder: z.number().int().min(0),
});

/** Seit v1.1: Material der Baustelle (aufsummiert je Artikel und Einheit). Keine Preise, keine Lieferanten. */
export const importSiteMaterialSchema = z.strictObject({
  externalId,
  siteExternalId: externalId,
  /** Artikel (entspricht `materials.externalId`), `null` bei freiem Text. */
  materialExternalId: externalId.nullable(),
  name: text(300),
  quantity,
  unit: optionalText(20),
});

export const importRowSchemas = {
  customers: importCustomerSchema,
  sites: importSiteSchema,
  employees: importEmployeeSchema,
  materials: importMaterialSchema,
  assignments: importAssignmentSchema,
  siteContacts: importSiteContactSchema,
  siteItems: importSiteItemSchema,
  siteMaterials: importSiteMaterialSchema,
} as const;

export type ImportEntity = keyof typeof importRowSchemas;
export const IMPORT_ENTITIES = Object.keys(importRowSchemas) as ImportEntity[];
/**
 * Seit v1.1, pro Lauf optional. Ein leerer Schnappschuss ist hier gültig (z. B. keine Einteilung) und
 * wird gesendet. Der „held“-Schutz der App gilt für sie nicht (Zahl schwankt von Natur aus).
 */
export const OPTIONAL_IMPORT_ENTITIES = [
  "assignments",
  "siteContacts",
  "siteItems",
  "siteMaterials",
] as const satisfies readonly ImportEntity[];
export type OptionalImportEntity = (typeof OPTIONAL_IMPORT_ENTITIES)[number];
export const isOptionalImportEntity = (entity: ImportEntity): entity is OptionalImportEntity =>
  (OPTIONAL_IMPORT_ENTITIES as readonly ImportEntity[]).includes(entity);
export type ImportRow<E extends ImportEntity> = z.infer<(typeof importRowSchemas)[E]>;

const batchBase = {
  /** Eine ID pro Sync-Lauf (UUID). */
  runId: z.uuid(),
  chunk: z
    .strictObject({ index: z.number().int().min(0), total: z.number().int().min(1) })
    .refine((c) => c.index < c.total, "index muss kleiner als total sein"),
};

const batchFor = <E extends ImportEntity>(entity: E) =>
  z.strictObject({
    ...batchBase,
    entity: z.literal(entity),
    rows: z.array(importRowSchemas[entity]).max(WINWORKER_IMPORT_MAX_ROWS),
  });

export const importBatchSchema = z.discriminatedUnion("entity", [
  batchFor("customers"),
  batchFor("sites"),
  batchFor("employees"),
  batchFor("materials"),
  batchFor("assignments"),
  batchFor("siteContacts"),
  batchFor("siteItems"),
  batchFor("siteMaterials"),
]);

export type ImportBatch = z.infer<typeof importBatchSchema>;

/** Antwort der Import-API auf einen angenommenen Block (HTTP 200). */
export const importResponseSchema = z.object({
  /** `held` = deutlich kleiner als der letzte Schnappschuss, von der App zurückgehalten. */
  status: z.enum(["receiving", "complete", "held"]),
  receivedChunks: z.number().int().min(0),
  totalChunks: z.number().int().min(1),
});
export type ImportResponse = z.infer<typeof importResponseSchema>;
