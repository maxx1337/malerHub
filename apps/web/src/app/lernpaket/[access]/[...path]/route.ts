import { PACKAGE_PATH } from "@/modules/training/domain";
import { createPackageReader, readPackageAccess, readRange } from "@/modules/training/packages";
import { contentTypeOf, injectBridge, packageCsp, safeDecode } from "@/modules/training/scorm";
import { fileStorage, signedUrlKey } from "@/server/storage";

let reader: ReturnType<typeof createPackageReader> | undefined;

/**
 * Dateien eines Lernpakets für den abgeschotteten Rahmen (ADR 0035). Ohne Anmeldung: Der Rahmen hat
 * einen leeren Ursprung und schickt keine Cookies. Der Schlüssel im Pfad gilt nur für dieses Paket
 * und wenige Stunden; ausgegeben wird er nur auf Seiten, die Anmeldung und Zuweisung prüfen.
 */
export async function GET(request: Request, { params }: { params: Promise<{ access: string }> }) {
  const { access } = await params;
  const prefix = readPackageAccess(signedUrlKey(), access);
  if (!prefix) return new Response(null, { status: 403 });
  const base = `${PACKAGE_PATH}/${access}`;
  const path = safeDecode(new URL(request.url).pathname.slice(base.length + 1)).normalize("NFC");
  const contentType = contentTypeOf(path);
  reader ??= createPackageReader(fileStorage());
  const stored = contentType && (await reader(prefix, path));
  if (!stored) return new Response(null, { status: 404 });

  const isHtml = contentType.startsWith("text/html");
  const data = isHtml ? injectBridge(stored) : stored;
  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Security-Policy": packageCsp(request.headers.get("host") ?? "", base),
    // Leerer Ursprung: Schriften und Daten des Pakets gelten als fremd. Der Schlüssel schützt.
    "Access-Control-Allow-Origin": "*",
    "Accept-Ranges": "bytes",
    // HTML enthält unsere Schnittstelle und soll nach einem Update nicht alt bleiben.
    "Cache-Control": isHtml ? "private, no-cache" : "private, max-age=7200, immutable",
    "Referrer-Policy": "no-referrer",
  });
  const range = readRange(request.headers.get("range"), data.byteLength);
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${data.byteLength}`);
    return new Response(null, { status: 416, headers });
  }
  if (!range) return new Response(data as BodyInit, { headers });
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${data.byteLength}`);
  return new Response(data.subarray(range.start, range.end + 1) as BodyInit, { status: 206, headers });
}
