# 0017 PWA: eigener Service Worker, Upload-Outbox in der Seite, Web Push ohne Drittanbieter

**Status:** angenommen (2026-12-14), Umsetzung Strang 3.

**Kontext:** Baustelle = Android mit wechselndem Netz, Geschäftsführung = iPhone. Fotos müssen auch ohne Netz aufgenommen und später zuverlässig hochgeladen werden. Benachrichtigungen ohne eigenen Push-Server oder kostenpflichtigen Dienst.

**Entscheidung:**
- **Service Worker handgeschrieben** (`apps/web/public/sw.js`, ~150 Zeilen) statt Serwist/Workbox: keine Build-Integration nötig (Turbopack), volle Kontrolle darüber, was gespeichert wird. Gespeichert werden nur statische Dateien (`/_next/static`, Icons) und die eigenständige Seite `public/offline.html` (ohne JS, ohne Personendaten). **Keine Seiten, API-Antworten oder Fotos im Cache** (Personendaten bleiben auf dem Server, geteilte Handys). Registrierung nur im Produktions-Build.
- **Outbox in IndexedDB (Dexie)**, abgearbeitet von der Seite (`PwaClient`: beim Start, bei `online`, beim Zurückkehren in die App und alle 30 s, solange Fotos warten) statt Background Sync (nur Chromium, nicht iPhone). Jeder Eintrag hat eine UUID als `Idempotency-Key` und die Person (`X-Outbox-Owner`); Upload-Endpunkte prüfen beides (`checkOutboxRequest`). Wiederholung mit wachsender Wartezeit (max. 15 min); 401 pausiert, dauerhafte 4xx werden als fehlgeschlagen angezeigt. Abmelden löscht die Outbox (mit Warnung, wenn noch Fotos warten).
- **Kamera nur per `getUserMedia`**, kein `<input type=file>` (keine Galerie). Bild wird per Canvas neu erzeugt (JPEG, max. 2048 px): keine EXIF-/GPS-Daten.
- **Web Push mit VAPID** über die Bibliothek `web-push` (MPL-2.0, nur genutzt, nicht verändert). Schlüssel optional per Env; ohne Schlüssel ist Push aus. Erlaubnis nur nach Tipp. Abos in `push_subscriptions` (RLS: nur eigene). Der Server sendet nur an bekannte Push-Dienste (Allowlist, Schutz vor SSRF). Inhalte ohne Personendaten.

**Folgen:**
- Benachrichtigungen laufen technisch über die Push-Dienste der Browser-Hersteller (Google FCM, Apple, Mozilla, Microsoft). Inhalt ist Ende-zu-Ende-verschlüsselt (RFC 8291), trotzdem nur neutrale Texte („Neue Aufgabe“) und App-Pfade. Kein AV-Vertrag mit uns nötig, aber im Verzeichnis der Verarbeitungstätigkeiten erwähnen.
- iPhone: Push erst ab iOS 16.4 und nur als App vom Home-Bildschirm.
- Benachrichtigungen an andere Personen und das Löschen von Abos gesperrter Personen laufen über die Rolle `job_service` ([ADR 0019](0019-hintergrund-jobs.md)).
- Bei Änderungen an `sw.js` die `VERSION` erhöhen.
- Ausnahme vorgeschlagen in [ADR 0026](0026-offline-erfassung.md) (noch nicht freigegeben): eine statische Erfassungsseite für Meldungen ohne Serverdaten im Cache, damit die Baustelle auch nach einem Kaltstart ohne Netz melden kann.
