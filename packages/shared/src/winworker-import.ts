import { z } from "zod";

/**
 * Vertrag zwischen Sync-Dienst (Büro) und Import-API (Cloud), Version 1.
 *
 * - Jeder Lauf schickt pro Entität einen **vollständigen Schnappschuss**, aufgeteilt in Blöcke.
 *   Die Import-API schreibt nur in Staging-Tabellen; erst wenn alle Blöcke eines Laufs da sind,
 *   gilt der Schnappschuss (fehlende Datensätze = in WinWorker gelöscht/inaktiv).
 * - **Datensparsamkeit:** nur Felder, die die App braucht. Neue Felder mit Personenbezug nur
 *   nach Rücksprache (CLAUDE.md, docs/privacy.md).
 * - Der Mandant ergibt sich aus dem API-Key, nie aus dem Inhalt.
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

export const importRowSchemas = {
  customers: importCustomerSchema,
  sites: importSiteSchema,
  employees: importEmployeeSchema,
  materials: importMaterialSchema,
} as const;

export type ImportEntity = keyof typeof importRowSchemas;
export const IMPORT_ENTITIES = Object.keys(importRowSchemas) as ImportEntity[];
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
