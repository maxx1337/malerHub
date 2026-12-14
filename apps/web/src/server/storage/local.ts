import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { assertValidKey, type FileStorage, type StoredObject } from "./types";

/**
 * Dateien im lokalen Dateisystem (Standard). In Produktion nur mit dauerhaftem Volume.
 * Dateien werden mit Rechten 0600 geschrieben; Ordner 0700.
 */
export function createLocalStorage(rootDir: string): FileStorage {
  const root = resolve(rootDir);
  const pathOf = (key: string) => {
    assertValidKey(key);
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw new Error("Ungültiger Speicherschlüssel");
    return full;
  };

  return {
    async put(key, data) {
      const file = pathOf(key);
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(file, data, { mode: 0o600 });
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      await rm(pathOf(key), { force: true });
    },
    async list(prefix) {
      const base = resolve(root, prefix);
      if (base !== root && !base.startsWith(root + sep)) return [];
      const result: StoredObject[] = [];
      const walk = async (dir: string): Promise<void> => {
        let entries: import("node:fs").Dirent[];
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
          throw error;
        }
        for (const entry of entries) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) await walk(full);
          else if (entry.isFile()) {
            result.push({
              key: relative(root, full).split(sep).join("/"),
              lastModified: (await stat(full)).mtime,
            });
          }
        }
      };
      await walk(base);
      return result;
    },
  };
}
