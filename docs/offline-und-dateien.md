# Offline, schwaches Netz und Dateien

Abgleich verbreiteter Empfehlungen für Offline-PWAs und Datei-Uploads mit dem Stand in MalerHub (Stand 2026-12-17). Zweck: nichts übersehen und nicht aus Versehen etwas einbauen, das bewusst anders entschieden ist. Grundlagen: [ADR 0017](adr/0017-pwa-offline-push.md) (Service Worker, Outbox, Kamera), [ADR 0026](adr/0026-offline-erfassung.md) (Erfassung ohne Netz), [ADR 0030](adr/0030-base-ui-und-shadcn.md) (UI-Bibliotheken).

**Geräte:** Wer ein Firmenhandy hat, nutzt es allein; die anderen nutzen ihr privates Handy. Handys werden nicht reihum geteilt. Die Schutzmaßnahmen für Personenwechsel auf einem Gerät (Vorname „Wird gesendet als …“, fremde Einträge in der Outbox, Löschen beim Abmelden) bleiben trotzdem, weil Firmenhandys bei Wechsel oder Ausscheiden weitergegeben werden.

Status: **umgesetzt**, **bewusst anders** (mit Grund, nicht nachbauen), **offen** (mit Aufgabe in [aufgaben.md](aufgaben.md)), **entfällt**.

## Leitplanken (gelten für jede Änderung)

- **Keine Seiten, API-Antworten oder Fotos im Cache des Service Workers.** Einzige Ausnahme `/meldungen/neu`. Weitere Offline-Seiten brauchen ein ADR (ADR 0017, 0026).
- **Offline wird nur neu erfasst, nicht bearbeitet.** Wer vorhandene Datensätze ohne Netz ändern lassen will, schreibt vorher ein ADR mit Konfliktregeln (wer gewinnt, wenn Büro und Baustelle denselben Datensatz ändern; Zusammenführen pro Feld statt Überschreiben; was die Person sieht).
- **Neues Bild an einem bestehenden Aushang** geht direkt an den Server, nicht über die Outbox (Bearbeiten nur mit Netz, Abbrechen muss wirken, [ADR 0028](adr/0028-aushaenge.md)). Ein neuer Aushang mit Bild nutzt die Outbox.
- **Jeder Eintrag aus dem Handy hat eine UUID vom Gerät** (zugleich Idempotency-Key); der Server legt nie doppelt an.
- **Senden nur bei offener App:** beim Start, bei `online`, beim Zurückkehren in die App und alle 30 s. Kein Background Sync (gibt es auf dem iPhone nicht).
- **Sync-Zustand sichtbar:** Wer etwas ohne Netz abschickt, sieht, dass es auf dem Handy liegt und noch nicht angekommen ist, und was bei einem Fehler zu tun ist.
- **Baustellen-Start schlank halten:** Schwere Bibliotheken nur in der Route, die sie braucht (Next.js teilt pro Route), Bausteine nur über Unterpfade importieren (`@base-ui/react/dialog`), Büro-Werkzeuge nicht in gemeinsame Client-Komponenten ziehen. PDF-Erzeugung läuft auf dem Server.
- **Neue lokale Daten auf dem Handy** in [privacy.md](privacy.md) beschreiben und beim Abmelden löschen.

## UI-Schicht und Bundle

| Empfehlung | Status | Stand / Grund |
|---|---|---|
| Unterpfad-Importe statt Haupteinstieg | umgesetzt | Base UI nur über Unterpfade, Strukturtest `ui-libraries.test.ts`. `lucide-react` optimiert Next.js selbst. React Aria wird nicht genutzt (ADR 0030). |
| Büro-Ansichten getrennt laden | umgesetzt | App Router lädt Code pro Route; Tabellen, Protokoll und PDF sind Server Components bzw. Server-Routen. Regel oben. |
| Sync-Zustand je Eintrag | umgesetzt | „Meine Meldungen“ und Führerscheinfoto zeigen „wird gesendet“ bzw. „nicht gesendet“ (`lib/outbox/sync-state.ts`), dazu Banner mit Anzahl und Liste unter „Dieses Gerät“. |

## Offline-Stack

| Empfehlung | Status | Stand / Grund |
|---|---|---|
| App-Shell mit Workbox | bewusst anders | Eigener `sw.js` (ADR 0017): nur statische Dateien, `offline.html` und die Erfassungsseite. Workbox/Serwist bräuchte mit Turbopack eine eigene Build-Stufe, und die Empfehlung „App öffnet komplett ohne Netz“ hieße Seiten mit Kunden- und Personendaten im Cache. Viele nutzen ihr privates Handy: Dort kann der Betrieb nichts aus der Ferne löschen, und die Daten blieben nach dem Abmelden oder Ausscheiden liegen. |
| Dexie für IndexedDB | umgesetzt | Outbox (`lib/outbox/outbox.ts`) und lokale Baustellenliste der Erfassungsseite. Schema mit Versionen; das Format auf den Geräten ist Vertrag (AGENTS.md). |
| `useLiveQuery` (`dexie-react-hooks`) | bewusst anders | Ereignis `OUTBOX_CHANGED` plus Neuladen genügt, keine zusätzliche Abhängigkeit. |
| Änderungen puffern, `workbox-background-sync` | umgesetzt, ohne Workbox | Outbox mit Wiederholung (5 s bis 15 min), 401 pausiert, dauerhafte Fehler sichtbar. Kein Background Sync (iPhone). |

## Stolpersteine Außendienst

| Empfehlung | Status | Stand / Grund |
|---|---|---|
| UUID auf dem Gerät | umgesetzt | `crypto.randomUUID()` je Eintrag, Server prüft `Idempotency-Key` und Person (`checkOutboxRequest`). |
| Konfliktregeln | gilt als Leitplanke | Offline gibt es nur neue Einträge, keine Bearbeitung. Vor der ersten Offline-Bearbeitung ADR (siehe oben). |
| iPhone früh auf echten Geräten | in Arbeit (A5) | [geraetetests.md](geraetetests.md): Kaltstart ohne Netz, Outbox nach Tagen ohne Nutzung, Kamera-Erlaubnis. Senden beim Öffnen und Zurückkehren ist umgesetzt. |

## Dateien (Fotos, später PDFs)

| Empfehlung | Status | Stand / Grund |
|---|---|---|
| Datei im Object Storage, Metadaten in Postgres | umgesetzt | `fileStorage()` (`local` in Dev, `s3` in Produktion möglich); in der DB Schlüssel und Größe (z. B. `reports.photo_key`, `photo_byte_size`), Anzeige nur über signierte URL. Typ ist immer JPEG. |
| Direkt-Upload per Presigned URL | bewusst anders | Upload läuft über den App-Server (`readPhotoUpload`): Größe wird beim Lesen begrenzt (10 MB, sonst 413), nur echtes JPEG (sonst 415), Anmeldung, Person und Idempotenz in einem Schritt, kein CORS am Bucket, keine halb hochgeladenen Objekte ohne Datensatz. Fotos sind nach dem Verkleinern meist unter 1 MB. **Neu bewerten**, wenn größere Dateien (Videos, große PDFs) kommen oder Uploads den Server messbar bremsen (siehe Auslöser in aufgaben.md). Dann `createPresignedPost` mit `content-length-range`, CORS nur für die App-Domains und Bestätigung per Server. |
| Größen- und Typgrenzen | umgesetzt | siehe oben; höchstens 60 Foto-Uploads je Person in 10 Minuten. |
| Bucket-CORS | entfällt | nur bei Direkt-Upload nötig; signierte GET-URLs für `<img>` brauchen kein CORS. |
| Vor dem Speichern verkleinern | umgesetzt | `CameraCapture`: Videobild in 4K angefordert (fällt auf die beste Auflösung zurück), Canvas, JPEG, höchstens 4096 px. Fotos aus Galerie oder Kamera-App: `lib/photo-normalize.ts` (`createImageBitmap` mit Drehung aus EXIF, Canvas, JPEG, höchstens 4096 px, unter 10 MB). In beiden Fällen fallen EXIF- und GPS-Daten weg; danach entfernt `stripJpegMetadata` übrige APP-Segmente (Safari schreibt beim Canvas-Export selbst einen EXIF-Block). |
| Bildqualität für Schäden und Schrift, Vorschaubild und Original | umgesetzt (Gerätetest offen, A5) | Meldungen: Galerie und Kamera-App erlaubt. Vorschaubild (480 px) erzeugt der Meldungen-Job auf dem Server (`reports.thumb_key`), die Outbox sendet weiter eine Datei je Eintrag. Listen laden das Vorschaubild, `/meldungen/foto/<id>` das Original mit Zoom. Führerschein bleibt Live-Aufnahme in 4K. HEIC: Safari auf dem iPhone liefert JPEG bzw. dekodiert es; Chrome auf Android kann HEIC nicht lesen und meldet das verständlich. |
| Metadaten und Blob in Dexie trennen | bewusst anders | Ein Eintrag je Upload; Abarbeitung und Zählung laden nur IDs über Indizes, Fotos werden einzeln gelesen. Trennen hieße das Format auf den Geräten ändern (Vertrag), ohne messbaren Nutzen. |
| Upload in drei Schritten (URL holen, PUT, bestätigen) | entfällt | Ein idempotenter POST an den Server (siehe Direkt-Upload). |
| Lokal erst nach Bestätigung löschen | umgesetzt | Outbox löscht den Eintrag erst nach 2xx vom Server. |

## Speicher im Browser

| Empfehlung | Status | Stand / Grund |
|---|---|---|
| `navigator.storage.persist()` | umgesetzt | beim ersten wartenden Eintrag (`enqueueUpload`), nicht bei jedem Start: Der Browser fragt nur, wenn es etwas zu schützen gibt. |
| Gemeinsame Speichergrenze (IndexedDB, Cache, OPFS) | beachtet | Cache enthält nur statische Dateien, wird beim Versionswechsel gekürzt; Outbox nur bis zum Senden. |
| Als App auf dem Home-Bildschirm | umgesetzt | Installationsanleitung in der App (`InstallGuide`); auf dem iPhone Voraussetzung für Push und eher dauerhaften Speicher. Prüfung in A5. |
