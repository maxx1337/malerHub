# 0017 PWA: eigener Service Worker, Upload-Outbox in der Seite, Web Push ohne Drittanbieter

**Status:** angenommen (2026-12-14), Umsetzung Strang 3.

**Kontext:** Baustelle = Android mit wechselndem Netz, Geschäftsführung = iPhone. Fotos müssen auch ohne Netz aufgenommen und später zuverlässig hochgeladen werden. Benachrichtigungen ohne eigenen Push-Server oder kostenpflichtigen Dienst.

**Entscheidung:**
- **Service Worker handgeschrieben** (`apps/web/public/sw.js`, ~150 Zeilen) statt Serwist/Workbox: keine Build-Integration nötig (Turbopack), volle Kontrolle darüber, was gespeichert wird. Gespeichert werden nur statische Dateien (`/_next/static`, Icons) und die eigenständige Seite `public/offline.html` (ohne JS, ohne Personendaten). **Keine Seiten, API-Antworten oder Fotos im Cache** (Personendaten bleiben auf dem Server; viele nutzen ihr privates Handy, Firmenhandys werden bei Wechsel weitergegeben). Registrierung nur im Produktions-Build.
- **Outbox in IndexedDB (Dexie)**, abgearbeitet von der Seite (`PwaClient`: beim Start, bei `online`, beim Zurückkehren in die App und alle 30 s, solange Fotos warten) statt Background Sync (nur Chromium, nicht iPhone). Jeder Eintrag hat eine UUID als `Idempotency-Key` und die Person (`X-Outbox-Owner`); Upload-Endpunkte prüfen beides (`checkOutboxRequest`). Wiederholung mit wachsender Wartezeit (max. 15 min); 401 pausiert, dauerhafte 4xx werden als fehlgeschlagen angezeigt. Abmelden löscht die Outbox (mit Warnung, wenn noch Fotos warten).
- **Kamera nur per `getUserMedia`**, kein `<input type=file>` (keine Galerie). Bild wird per Canvas neu erzeugt (JPEG, max. 2048 px): keine EXIF-/GPS-Daten.
- **Web Push mit VAPID** über die Bibliothek `web-push` (MPL-2.0, nur genutzt, nicht verändert). Schlüssel optional per Env; ohne Schlüssel ist Push aus. Erlaubnis nur nach Tipp. Abos in `push_subscriptions` (RLS: nur eigene). Der Server sendet nur an bekannte Push-Dienste (Allowlist, Schutz vor SSRF). Inhalte ohne Personendaten.

**Folgen:**
- Benachrichtigungen laufen technisch über die Push-Dienste der Browser-Hersteller (Google FCM, Apple, Mozilla, Microsoft). Inhalt ist Ende-zu-Ende-verschlüsselt (RFC 8291), trotzdem nur neutrale Texte („Neue Aufgabe“) und App-Pfade. Kein AV-Vertrag mit uns nötig, aber im Verzeichnis der Verarbeitungstätigkeiten erwähnen.
- iPhone: Push erst ab iOS 16.4 und nur als App vom Home-Bildschirm.
- Benachrichtigungen an andere Personen und das Löschen von Abos gesperrter Personen laufen über die Rolle `job_service` ([ADR 0019](0019-hintergrund-jobs.md)).
- Bei Änderungen an `sw.js` die `VERSION` erhöhen.
- Ausnahme nach [ADR 0026](0026-offline-erfassung.md): eine statische Erfassungsseite für Meldungen ohne Serverdaten im Cache, damit die Baustelle auch nach einem Kaltstart ohne Netz melden kann.

**Ergänzung 2026-12-17 (Kamera nur für den Führerschein):** „Nur Kamera, keine Galerie“ gilt nur für Führerscheinfotos: Die Kontrolle soll den Führerschein zeigen, den die Person jetzt in der Hand hat, kein altes Bild. Andere Fotos (Meldungen) dürfen auch aus der Galerie oder der Kamera-App des Handys kommen (volle Auflösung, Fokus, HDR, auch früher aufgenommene Schäden). Für alle Fotos bleibt: auf dem Handy neu erzeugen (keine EXIF-, GPS- oder Gerätedaten), Upload nur über die Outbox. Umgesetzt mit A8: Meldungen bieten „Foto hinzufügen“ (Live-Kamera) und „Aus Galerie oder Kamera-App wählen“; die Datei wird auf dem Handy neu erzeugt (`lib/photo-normalize.ts`, höchstens 4096 px). Die Live-Kamera fordert 4K an.

**Ergänzung 2026-12-17 (Updates, Declarative Push, Badges):**
- **Updates ohne Schmerzen:** Ein neuer Service Worker übernimmt nur bei der ersten Installation sofort. Sonst wartet er, die Seite zeigt „Neue Version verfügbar“ und aktiviert ihn auf Tipp (`SKIP_WAITING`, danach Neuladen bei `controllerchange`). Zusätzlich vergleicht die App ihren Build (`NEXT_PUBLIC_BUILD_ID`, beim Bauen in `next.config.ts` festgelegt) mit `/api/version` beim Zurückkehren und alle 15 min. Neu geladen wird nur auf Tipp oder beim nächsten Seitenwechsel, nie mitten in einer Eingabe. Kein Serwist/Workbox: Precaching wäre hier abgeschaltet, Turbopack bräuchte einen esbuild-Route-Handler.
- **Declarative Web Push:** Der Server sendet `{ web_push: 8030, notification: { title, body, navigate, lang, app_badge } }`. Safari (ab 18.4) zeigt das ohne Service Worker an und setzt den Zähler selbst; `sw.js` liest dasselbe Format (und das alte) für Chrome, Edge, Firefox.
- **Zähler am App-Symbol (Badging API):** Einzige Quelle ist der Server (`badgeCount`, neue offene Meldungen seit dem letzten Ansehen der Liste, Tabelle `inbox_reads`). Push trägt den absoluten Stand, die App setzt ihn beim Start, Zurückkehren und Seitenwechsel (`/api/badge`) und beim Ansehen der Liste (`InboxSeen`). Ohne API passiert nichts. Andere Geräte derselben Person gleichen sich beim nächsten Öffnen oder Push an (stille Pushes gibt es im Web nicht).
- **Abo-Pflege:** `pushsubscriptionchange` im Service Worker meldet erneuerte Abos an `/api/push/abo`; beim App-Start gleicht `resyncPushSubscription` ein vorhandenes Abo mit dem Server ab, ohne je nach Erlaubnis zu fragen.
