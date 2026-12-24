import { createHmac, timingSafeEqual } from "node:crypto";
import { strFromU8, strToU8 } from "fflate";
import * as z from "zod";
import type { FileStorage } from "@/server/storage/types";
import { packageParts } from "./domain";
import { contentTypeOf, extract, inspectPackage, type Manifest, PackageError } from "./scorm";

/** Dateien der Lernpakete im Speicher: hochgeladene Teile, ausgepackte Dateien, Dateiliste. */

export const trainingPrefix = (tenantId: string) => `training/${tenantId}/`;
export const packagePrefix = (tenantId: string, packageId: string) =>
  `${trainingPrefix(tenantId)}${packageId}/`;
const partKey = (prefix: string, part: number) => `${prefix}part-${part}`;
const fileKey = (prefix: string, index: number) => `${prefix}file-${index}`;
const listKey = (prefix: string) => `${prefix}files.json`;

export const storePart = (storage: FileStorage, prefix: string, part: number, data: Uint8Array) =>
  storage.put(partKey(prefix, part), data, "application/octet-stream");

const AT_ONCE = 8;

/** Teile zusammensetzen, prüfen, auspacken und einzeln speichern. Danach sind die Teile gelöscht. */
export async function unpack(
  storage: FileStorage,
  prefix: string,
  byteSize: number,
): Promise<Manifest & { fileCount: number }> {
  const parts = packageParts(byteSize);
  const zip = new Uint8Array(byteSize);
  let offset = 0;
  for (let part = 0; part < parts; part++) {
    const data = await storage.get(partKey(prefix, part));
    if (!data || offset + data.byteLength > byteSize) throw new PackageError("Der Upload ist unvollständig.");
    zip.set(data, offset);
    offset += data.byteLength;
  }
  if (offset !== byteSize) throw new PackageError("Der Upload ist unvollständig.");

  const { title, launch, entries } = inspectPackage(zip);
  for (let i = 0; i < entries.length; i += AT_ONCE) {
    const files = extract(zip, entries.slice(i, i + AT_ONCE));
    await Promise.all(
      files.map(({ entry, data }, n) =>
        storage.put(fileKey(prefix, i + n), data, contentTypeOf(entry.path) ?? "application/octet-stream"),
      ),
    );
  }
  await storage.put(listKey(prefix), strToU8(JSON.stringify(entries.map((e) => e.path))), "application/json");
  for (let part = 0; part < parts; part++) await storage.delete(partKey(prefix, part));
  return { title, launch, fileCount: entries.length };
}

let turn: Promise<unknown> = Promise.resolve();
/** Wie `unpack`, aber je Prozess nur eines zur Zeit: Ein Paket liegt dabei ganz im Arbeitsspeicher. */
export function unpackInTurn(...args: Parameters<typeof unpack>): ReturnType<typeof unpack> {
  const run = turn.then(() => unpack(...args));
  turn = run.catch(() => undefined);
  return run;
}

/** Alle Dateien eines Pakets löschen (Job). Gibt die Anzahl zurück. */
export async function deletePackageFiles(storage: FileStorage, prefix: string): Promise<number> {
  const objects = await storage.list(prefix);
  for (const object of objects) await storage.delete(object.key);
  return objects.length;
}

// --- Auslieferung ---

const fileList = z.array(z.string());
const MAX_CACHED_LISTS = 20;

/** Liefert Dateien eines Pakets. Dateilisten bleiben im Arbeitsspeicher (Pakete ändern sich nie). */
export function createPackageReader(storage: FileStorage) {
  const lists = new Map<string, Map<string, number>>();
  return async (prefix: string, path: string): Promise<Uint8Array | null> => {
    let list = lists.get(prefix);
    if (!list) {
      const raw = await storage.get(listKey(prefix));
      if (!raw) return null;
      list = new Map(fileList.parse(JSON.parse(strFromU8(raw))).map((p, i) => [p, i]));
      const oldest = lists.keys().next().value;
      if (lists.size >= MAX_CACHED_LISTS && oldest) lists.delete(oldest);
      lists.set(prefix, list);
    }
    const index = list.get(path);
    return index === undefined ? null : storage.get(fileKey(prefix, index));
  };
}

/**
 * Schlüssel im Pfad statt Cookie: Der abgeschottete Rahmen hat einen leeren Ursprung, der Browser
 * schickt dort keine Anmeldung mit. Gilt nur für ein Paket und zwei bis vier Stunden. Der Ablauf ist
 * auf feste Zwei-Stunden-Schritte gerundet, damit erneutes Öffnen Dateien aus dem Browser-Cache nutzt.
 */
const STEP_SECONDS = 2 * 60 * 60;
const signAccess = (key: Buffer, value: string) =>
  createHmac("sha256", key).update(`training-package|${value}`).digest("base64url");

export function packageAccess(key: Buffer, tenantId: string, packageId: string, now = Date.now()): string {
  const expires = (Math.floor(now / 1000 / STEP_SECONDS) + 2) * STEP_SECONDS;
  const value = `${tenantId}.${packageId}.${expires}`;
  return `${value}.${signAccess(key, value)}`;
}

/** Speicherort des Pakets, für das der Schlüssel gilt; sonst `null`. */
export function readPackageAccess(key: Buffer, access: string, now = Date.now()): string | null {
  const [tenantId = "", packageId = "", expires = "", signature = "", ...rest] = access.split(".");
  if (rest.length > 0) return null;
  const expected = Buffer.from(signAccess(key, `${tenantId}.${packageId}.${expires}`));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(expires) > now / 1000 ? packagePrefix(tenantId, packageId) : null;
}

/** Teilbereich einer Datei (`Range: bytes=…`). iPhones spielen Videos nur damit ab. */
export function readRange(
  header: string | null,
  size: number,
): { start: number; end: number } | "invalid" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (match[1] === "" && match[2] === "")) return null;
  const last = size - 1;
  const start = match[1] === "" ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const end = match[1] === "" || match[2] === "" ? last : Math.min(Number(match[2]), last);
  return start > end || start > last ? "invalid" : { start, end };
}
