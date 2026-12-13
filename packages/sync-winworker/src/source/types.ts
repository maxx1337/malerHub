import type { ImportEntity } from "@malerhub/shared/winworker-import";

/** Ein Wert, wie ihn der SQL-Treiber liefert. */
export type RawValue = string | number | boolean | Date | null | undefined;

/**
 * Rohzeile aus WinWorker. Die SQL-Abfragen benennen die WinWorker-Spalten per Alias in diese
 * festen Namen um (snake_case), damit das Mapping unabhängig von WinWorker-Spaltennamen bleibt.
 */
export type RawRow = Record<string, RawValue>;

/** Quelle der Stammdaten: echte WinWorker-DB (nur lesend) oder Mock. */
export interface WinWorkerSource {
  read(entity: ImportEntity): Promise<RawRow[]>;
  close(): Promise<void>;
}
