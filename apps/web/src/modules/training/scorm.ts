import { strFromU8, unzipSync } from "fflate";
import { SCORM_MESSAGE } from "./scorm-bridge";

/**
 * SCORM-1.2-Pakete prüfen, auspacken und abspielbar machen (ADR 0035). Der Inhalt ist fremder Code:
 * Er läuft in einem Rahmen mit eigenem, leerem Ursprung (CSP `sandbox` ohne `allow-same-origin`) und
 * erreicht weder Anmeldung noch App-Daten noch das Internet. Zurück kommt nur der Lernstand per
 * `postMessage`; übernommen wird daraus einzig „bestanden“.
 */

/** Dateitypen, die Lernpakete brauchen. Alles andere (z. B. Schemas, Programme) wird nicht gespeichert. */
const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  txt: "text/plain; charset=utf-8",
  vtt: "text/vtt; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
  ico: "image/x-icon",
  cur: "image/x-icon",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  eot: "application/vnd.ms-fontobject",
  pdf: "application/pdf",
};

export const contentTypeOf = (path: string): string | null =>
  CONTENT_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? null;

export const PACKAGE_LIMITS = {
  files: 2000,
  fileBytes: 60 * 1024 * 1024,
  totalBytes: 300 * 1024 * 1024,
  manifestBytes: 2 * 1024 * 1024,
} as const;

/** Meldung für die Person im Büro, die das Paket hochlädt. */
export class PackageError extends Error {}

const MANIFEST = "imsmanifest.xml";

/**
 * Pfad im Paket vereinheitlichen. `null`, wenn er aus dem Paket hinausführt. Pfade sind nur Namen in
 * der Dateiliste, gespeichert wird nie unter ihnen.
 */
export function normalizePath(raw: string): string | null {
  const parts: string[] = [];
  for (const part of raw.replaceAll("\\", "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  // Umlaute kommen je nach Zip-Programm als ein oder zwei Zeichen an.
  const path = parts.join("/").normalize("NFC");
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Steuerzeichen in Namen ablehnen
  return path && path.length <= 400 && !/[\u0000-\u001f]/.test(path) ? path : null;
}

const decodeXml = (value: string) =>
  value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(x?)([0-9a-f]{1,6});/gi, (all, hex: string, digits: string) => {
      const code = Number.parseInt(digits, hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name = "", double, single] of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    found[name.toLowerCase()] = decodeXml(double ?? single ?? "");
  }
  return found;
}

export interface Manifest {
  title: string;
  /** Startdatei samt Parametern, z. B. `index_lms.html`. */
  launch: string;
}

/**
 * Titel und Startdatei aus `imsmanifest.xml`. Bewusst kein vollständiger XML-Parser: gebraucht werden
 * nur wenige Angaben, und externe Verweise im XML bleiben so wirkungslos.
 */
export function parseManifest(xml: string): Manifest {
  const source = xml.replace(/<!--[\s\S]*?-->/g, "");
  const version = /<(?:\w+:)?schemaversion[^>]*>([\s\S]*?)<\//i.exec(source)?.[1]?.trim();
  if (version && !version.startsWith("1.2")) {
    throw new PackageError("Das Paket nutzt SCORM 2004. MalerHub kann nur SCORM 1.2 abspielen.");
  }
  const resources = [...source.matchAll(/<(?:\w+:)?resource\s([^>]*)>/gi)].map(([, tag = ""]) =>
    attributes(tag),
  );
  const items = [...source.matchAll(/<(?:\w+:)?item\s([^>]*)>/gi)]
    .map(([, tag = ""]) => attributes(tag).identifierref)
    .filter((ref) => ref !== undefined);
  const launchable = [...new Set(items)].flatMap((ref) =>
    resources.filter((r) => r.identifier === ref && r.href),
  );
  if (launchable.length > 1) {
    throw new PackageError("Das Paket enthält mehrere Lernmodule. Bitte ein Paket mit einem Modul wählen.");
  }
  const resource = launchable[0] ?? resources.find((r) => r.href);
  if (!resource?.href) throw new PackageError("Im Paket fehlt die Angabe, womit das Lernmodul startet.");
  const organization = /<(?:\w+:)?organization[\s>][\s\S]*?<(?:\w+:)?title[^>]*>([\s\S]*?)<\//i.exec(
    source,
  )?.[1];
  return {
    title: decodeXml(organization ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200),
    launch: `${resource["xml:base"] ?? ""}${resource.href}`,
  };
}

export interface PackageEntry {
  /** Name in der Zip-Datei. */
  name: string;
  path: string;
  size: number;
}

export interface PackageContents extends Manifest {
  entries: PackageEntry[];
}

/** Zeichen 0x80 bis 0xFF der alten DOS-Kodierung, in der Windows Dateinamen in Zip-Dateien schreibt. */
const DOS_CHARS =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

/** Dateinamen ohne Angabe der Kodierung: UTF-8, wenn es aufgeht, sonst DOS. */
export function filenameDecoder(name: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(name);
  } catch {
    return Array.from(name, (b) => (b < 0x80 ? String.fromCharCode(b) : DOS_CHARS[b - 0x80])).join("");
  }
}

function readZip<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof PackageError) throw error;
    throw new PackageError("Die Datei ist keine gültige Zip-Datei.");
  }
}

/** Paket prüfen, ohne es auszupacken: Grenzen, Pfade, Manifest, Startdatei. */
export function inspectPackage(zip: Uint8Array): PackageContents {
  const all: PackageEntry[] = [];
  let total = 0;
  let totalPacked = 0;
  readZip(() =>
    unzipSync(zip, {
      filenameDecoder,
      filter: ({ name, size: packed, originalSize, compression }) => {
        if (name.endsWith("/") || name.startsWith("__MACOSX/")) return false;
        const path = normalizePath(name);
        if (!path) throw new PackageError("Das Paket enthält ungültige Dateinamen.");
        // Unkomprimierte Dateien packt fflate nach `packed` aus, egal welche Größe daneben steht.
        if (compression === 0 && packed !== originalSize) throw new PackageError("Das Paket ist beschädigt.");
        // Mehrere Einträge auf dieselben Daten: zusammen mehr als die ganze Datei.
        totalPacked += packed;
        if (totalPacked > zip.byteLength) throw new PackageError("Das Paket ist beschädigt.");
        total += originalSize;
        if (all.length >= PACKAGE_LIMITS.files) throw new PackageError("Das Paket enthält zu viele Dateien.");
        if (originalSize > PACKAGE_LIMITS.fileBytes || total > PACKAGE_LIMITS.totalBytes) {
          throw new PackageError("Das Paket ist ausgepackt zu groß.");
        }
        all.push({ name, path, size: originalSize });
        return false;
      },
    }),
  );
  const manifests = all.filter((e) => e.path === MANIFEST || e.path.endsWith(`/${MANIFEST}`));
  const manifest = manifests.sort((a, b) => a.path.length - b.path.length)[0];
  if (!manifest) throw new PackageError("Das ist kein SCORM-Paket: Die Datei imsmanifest.xml fehlt.");
  if (manifest.size > PACKAGE_LIMITS.manifestBytes) throw new PackageError("Das Paket ist beschädigt.");
  const { title, launch } = parseManifest(strFromU8(extract(zip, [manifest])[0]?.data ?? new Uint8Array()));

  // Manche Zip-Programme legen alles in einen Ordner: der Ordner des Manifests ist die Wurzel.
  const root = manifest.path.slice(0, -MANIFEST.length);
  const entries = all
    .filter((e) => e.path.startsWith(root) && contentTypeOf(e.path) !== null)
    .map((e) => ({ ...e, path: e.path.slice(root.length) }));
  if (new Set(entries.map((e) => e.path)).size !== entries.length) {
    throw new PackageError("Das Paket enthält Dateien doppelt.");
  }
  const [file = ""] = launch.split(/[?#]/);
  const start = normalizePath(safeDecode(file));
  if (/^[a-z][a-z0-9+.-]*:/i.test(launch) || !start || !entries.some((e) => e.path === start)) {
    throw new PackageError("Die Startdatei des Lernmoduls fehlt im Paket.");
  }
  return { title, launch: encodePath(start) + launch.slice(file.length), entries };
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/**
 * Einzelne Dateien auspacken. In kleinen Gruppen aufrufen, damit nie das ganze Paket im Speicher
 * liegt. Die Größen hat `inspectPackage` vorher geprüft: Mehr als angegeben kommt nicht heraus.
 */
export function extract<T extends { name: string }>(
  zip: Uint8Array,
  entries: readonly T[],
): { entry: T; data: Uint8Array }[] {
  const wanted = new Set(entries.map((e) => e.name));
  const files = readZip(() => unzipSync(zip, { filenameDecoder, filter: ({ name }) => wanted.has(name) }));
  return entries.map((entry) => {
    const data = files[entry.name];
    if (!data) throw new PackageError("Das Paket ist beschädigt.");
    return { entry, data };
  });
}

/**
 * Schnittstelle für das Paket, am Anfang jeder HTML-Seite eingesetzt. SCORM-Pakete suchen `API` in den
 * übergeordneten Fenstern; die sind im abgeschotteten Rahmen gesperrt. Deshalb steht `API` im Fenster
 * selbst, und `window.parent` zeigt auf einen Platzhalter. Zwischenstände (`suspend_data`) bleiben nur
 * auf diesem Gerät: Die Lernseite gibt sie über den Rahmennamen zurück. Browserspeicher ist im Rahmen
 * gesperrt und wird durch einen flüchtigen ersetzt, sonst brechen manche Pakete ab. Zeigt ein Paket
 * seinen Kurs in einem inneren Rahmen, reicht die äußere Seite dessen Meldungen weiter. Meldet das
 * Paket bis zum Ende gar keinen Lernstand, gilt es nach SCORM 1.2 mit `LMSFinish` als abgeschlossen.
 */
const BRIDGE = `(()=>{
const host=window.parent;
let told=false,saved={};try{saved=JSON.parse(window.name)||{}}catch{}
const data={"cmi.core._children":"student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time","cmi.core.score._children":"raw,min,max","cmi.core.student_id":"","cmi.core.student_name":"","cmi.core.credit":"credit","cmi.core.lesson_mode":"normal","cmi.core.lesson_status":"not attempted","cmi.core.lesson_location":"","cmi.core.total_time":"0000:00:00","cmi.launch_data":"","cmi.suspend_data":""};
const keep=["cmi.core.lesson_location","cmi.suspend_data"];
for(const k of keep)if(typeof saved[k]==="string")data[k]=saved[k];
if(keep.some((k)=>data[k]))data["cmi.core.lesson_status"]="incomplete";
data["cmi.core.entry"]=data["cmi.suspend_data"]||data["cmi.core.lesson_location"]?"resume":"ab-initio";
const send=()=>host.postMessage({type:"${SCORM_MESSAGE}",status:data["cmi.core.lesson_status"],saved:Object.fromEntries(keep.map((k)=>[k,data[k]]))},"*");
const API={LMSInitialize:()=>"true",LMSFinish(){if(!told)data["cmi.core.lesson_status"]="completed";send();return"true"},LMSGetValue:(k)=>data[k]??"",LMSSetValue(k,v){data[k]=String(v);if(k==="cmi.core.lesson_status"){told=true;send()}return"true"},LMSCommit(){send();return"true"},LMSGetLastError:()=>"0",LMSGetErrorString:()=>"",LMSGetDiagnostic:()=>""};
const outer={API,location:{href:"about:blank"},postMessage(){},opener:null};outer.parent=outer;outer.top=outer;
window.API=API;window.parent=outer;
window.addEventListener("message",(e)=>{if(e.source!==host&&e.data?.type==="${SCORM_MESSAGE}"){told=true;host.postMessage(e.data,"*")}});
const memory=()=>{const m=new Map();return{getItem:(k)=>m.get(String(k))??null,setItem:(k,v)=>void m.set(String(k),String(v)),removeItem:(k)=>void m.delete(String(k)),clear:()=>m.clear(),key:(i)=>[...m.keys()][i]??null,get length(){return m.size}}};
for(const n of["localStorage","sessionStorage"])try{window[n]}catch{Object.defineProperty(window,n,{value:memory()})}
})()`;

/** Schnittstelle so früh wie möglich einsetzen, vor allen Skripten des Pakets. */
export function injectBridge(html: Uint8Array): Uint8Array {
  // Einbyte-Kodierung: Bytes bleiben unverändert, egal welche Zeichenkodierung die Seite hat.
  const source = Buffer.from(html.buffer, html.byteOffset, html.byteLength).toString("latin1");
  const at =
    /<head(?:\s[^>]*)?>/i.exec(source) ??
    /<html(?:\s[^>]*)?>/i.exec(source) ??
    /<!doctype[^>]*>/i.exec(source);
  const index = at ? at.index + at[0].length : 0;
  return new Uint8Array(
    Buffer.from(`${source.slice(0, index)}<script>${BRIDGE}</script>${source.slice(index)}`, "latin1"),
  );
}

/**
 * Content-Security-Policy für Dateien eines Pakets: eigener leerer Ursprung, laden nur aus genau
 * diesem Paket (`base` = Host und Pfad mit Schlüssel), keine Formulare. Ohne `frame-ancestors`: Wegen
 * des leeren Ursprungs träfe `'self'` nie auf Seiten des Pakets zu, innere Rahmen blieben gesperrt.
 * Einbetten kann nur, wer den Schlüssel kennt, und erreicht damit weder Anmeldung noch Daten.
 */
export function packageCsp(host: string, basePath: string): string {
  const own = `${host}${basePath}/`;
  return [
    "sandbox allow-scripts",
    `default-src ${own} data: blob: 'unsafe-inline' 'unsafe-eval'`,
    "object-src 'none'",
    "form-action 'none'",
    `base-uri ${own}`,
  ].join("; ");
}
