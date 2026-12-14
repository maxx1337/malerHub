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

    for (const r of rejected.slice(0, 20)) {
      logger.warn(`${entity}: Zeile ${r.index} verworfen (Felder: ${r.fields.join(", ")})`);
    }

    // Ein leerer oder stark fehlerhafter Schnappschuss würde in der App massenhaft deaktivieren.
    let reason: string | null = null;
    if (raw.length === 0) reason = "keine Zeilen gelesen";
    else if (rejected.length / raw.length > MAX_REJECTED_RATIO)
      reason = `${rejected.length} von ${raw.length} Zeilen ungültig`;
    if (reason) {
      logger.warn(`${entity}: nicht übertragen (${reason}).`);
      results.push({ entity, outcome: "skipped" });
      continue;
    }

    const counts = `${rows.length} gültig, ${rejected.length} verworfen`;
    if (client) {
      const { chunks, status } = await client.push(runId, entity, rows);
      logger.info(`${entity}: ${counts}, übertragen in ${chunks} Block/Blöcken.`);
      if (status === "held") {
        logger.warn(
          `${entity}: von der App zurückgehalten (deutlich weniger Zeilen als zuletzt), bitte prüfen.`,
        );
      } else if (status !== "complete") {
        logger.warn(
          `${entity}: App meldet den Schnappschuss nicht als vollständig (${status ?? "ohne Antwort"}).`,
        );
      }
    } else {
      logger.info(`${entity}: ${counts} (Probelauf, nichts gesendet).`);
    }
    results.push({ entity, outcome: client ? "pushed" : "dry-run" });
  }
  return results;
}
