import { strToU8, zipSync } from "fflate";

/** Eigenes Mini-Lernpaket für Tests (SCORM 1.2), kein fremder Inhalt. */
export const TEST_MANIFEST = (href = "start.html", version = "1.2") => `<?xml version="1.0"?>
<manifest identifier="m" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>${version}</schemaversion></metadata>
  <organizations default="o"><organization identifier="o"><title>Leitern &amp; Tritte</title>
    <item identifier="i" identifierref="r"><title>Modul</title></item></organization></organizations>
  <resources><resource identifier="r" type="webcontent" adlcp:scormtype="sco" href="${href}"/></resources>
</manifest>`;

/** Sucht `API` wie echte Pakete über `window.parent` und meldet den Abschluss per Knopf. */
export const TEST_PAGE = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Leitern</title></head>
<body><h1>Leitern sicher benutzen</h1><button id="fertig">Kurs abschließen</button>
<script src="kurs.js"></script></body></html>`;
const TEST_SCRIPT = `let w=window;while(!w.API&&w.parent!==w)w=w.parent;
const api=w.API;api.LMSInitialize("");
document.getElementById("fertig").addEventListener("click",()=>{
api.LMSSetValue("cmi.core.score.raw","40");api.LMSSetValue("cmi.core.lesson_status","passed");api.LMSCommit("");});`;

export function testPackage(files: Record<string, string> = {}, folder = ""): Uint8Array {
  const all = {
    "imsmanifest.xml": TEST_MANIFEST(),
    "start.html": TEST_PAGE,
    "kurs.js": TEST_SCRIPT,
    ...files,
  };
  return zipSync(Object.fromEntries(Object.entries(all).map(([k, v]) => [folder + k, strToU8(v)])));
}
