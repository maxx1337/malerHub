/**
 * Dateispeicher (Fotos). Implementierungen: lokal (Dateisystem, Standard und für Dev/Tests),
 * S3-kompatibel (z. B. Hetzner Object Storage) und im Speicher (Tests).
 * Schlüssel sind von der App erzeugte Pfade wie `license-check/<tenantId>/<checkId>/<uuid>.jpg`.
 * Der Browser bekommt nie direkten Zugriff: Auslieferung nur über signierte App-URLs (`signed-url.ts`).
 */
export interface StoredObject {
  key: string;
  lastModified: Date;
}

export interface FileStorage {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  /** `null`, wenn es die Datei nicht gibt. */
  get(key: string): Promise<Uint8Array | null>;
  /** Löscht die Datei; fehlt sie schon, ist das kein Fehler. */
  delete(key: string): Promise<void>;
  /** Alle Dateien unter einem Präfix (für den Aufräum-Job). */
  list(prefix: string): Promise<StoredObject[]>;
}

const KEY_RE = /^[a-z0-9-]+(\/[A-Za-z0-9._-]+)+$/;

/** Nur von der App erzeugte, einfache Pfade (kein `..`, keine absoluten Pfade). */
export function assertValidKey(key: string): void {
  if (!KEY_RE.test(key) || key.split("/").some((part) => part === "." || part === "..")) {
    throw new Error("Ungültiger Speicherschlüssel");
  }
}

/** Für Tests: Speicher im Arbeitsspeicher. */
export function createMemoryStorage(now: () => Date = () => new Date()): FileStorage & {
  readonly files: Map<string, { data: Uint8Array; lastModified: Date }>;
} {
  const files = new Map<string, { data: Uint8Array; lastModified: Date }>();
  return {
    files,
    async put(key, data) {
      assertValidKey(key);
      files.set(key, { data, lastModified: now() });
    },
    async get(key) {
      assertValidKey(key);
      return files.get(key)?.data ?? null;
    },
    async delete(key) {
      assertValidKey(key);
      files.delete(key);
    },
    async list(prefix) {
      return [...files.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, file]) => ({ key, lastModified: file.lastModified }));
    },
  };
}
