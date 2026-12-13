import { randomUUID } from "node:crypto";
import { IMPORT_ENTITIES, type ImportEntity } from "@malerhub/shared/winworker-import";
import { mapRows } from "./mapping";
import type { ImportClient } from "./push";
import type { WinWorkerSource } from "./source/types";

/** Logger ohne Personendaten: nur Entitäten, Zahlen, Feldnamen. */
export interface SyncLogger {
  info(message: string): void;
  warn(message: string): void;
}

/** Ab diesem Anteil verworfener Zeilen wird eine Entität nicht übertragen (vermutlich falsches Mapping). */
export const MAX_REJECTED_RATIO = 0.1;

export interface EntityResult {
  entity: ImportEntity;
  read: number;
  valid: number;
  rejected: number;
  /** `pushed` = übertragen, `dry-run` = nur geprüft, `skipped` = aus Sicherheitsgründen nicht übertragen. */
  outcome: "pushed" | "dry-run" | "skipped";
}

export interface SyncOptions {
  source: WinWorkerSource;
  /** `null` = Probelauf: lesen und prüfen, nichts senden. */
  client: ImportClient | null;
  logger: SyncLogger;
  runId?: string;
}

/**
 * Ein Sync-Lauf: pro Entität lesen → prüfen → vollständigen Schnappschuss senden.
 * Kunden vor Baustellen, damit Verweise beim Import auflösbar sind.
 */
export async function runSync({
  source,
  client,
  logger,
  runId = randomUUID(),
}: SyncOptions): Promise<EntityResult[]> {
  const results: EntityResult[] = [];
  for (const entity of IMPORT_ENTITIES) {
    const raw = await source.read(entity);
    const { rows, rejected } = mapRows(entity, raw);
    const base = { entity, read: raw.length, valid: rows.length, rejected: rejected.length };

    for (const r of rejected.slice(0, 20)) {
      logger.warn(`${entity}: Zeile ${r.index} verworfen (Felder: ${r.fields.join(", ")})`);
    }

    // Ein leerer oder stark fehlerhafter Schnappschuss würde in der App massenhaft deaktivieren.
    const reason =
      raw.length === 0
        ? "keine Zeilen gelesen"
        : rejected.length / raw.length > MAX_REJECTED_RATIO
          ? `${rejected.length} von ${raw.length} Zeilen ungültig`
          : null;
    if (reason) {
      logger.warn(`${entity}: nicht übertragen (${reason}).`);
      results.push({ ...base, outcome: "skipped" });
      continue;
    }

    if (client) {
      const { chunks } = await client.push(runId, entity, rows);
      logger.info(
        `${entity}: ${rows.length} übertragen in ${chunks} Block/Blöcken, ${rejected.length} verworfen.`,
      );
      results.push({ ...base, outcome: "pushed" });
    } else {
      logger.info(
        `${entity}: ${rows.length} gültig, ${rejected.length} verworfen (Probelauf, nichts gesendet).`,
      );
      results.push({ ...base, outcome: "dry-run" });
    }
  }
  return results;
}
