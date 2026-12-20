# Aufgaben

Abarbeitbare Aufgaben aus der Architektur-Analyse vom 2026-12-15. Grundsatzentscheidung: **integrierter Next.js-Ansatz bleibt**; die Fachlogik wird innerhalb des Repos in eine einheitliche Use-Case-Schicht gezogen. Eine Aufteilung in zwei Apps erst bei den Auslösern unten.

**So arbeiten:** Eine Aufgabe = ein Issue = ein Branch/PR ([arbeitsablauf.md](arbeitsablauf.md)). Status hier pflegen (`offen` → `in Arbeit` → `erledigt (PR #…)`). Für jede Aufgabe gilt die Definition of Done aus [AGENTS.md](../AGENTS.md). 🔒 = vorher den Menschen fragen (Schema mit Datenverlust, neue Dienste mit Kosten, Personendaten, RLS-Grundprinzipien, Abweichung von Regeln).

## Festgelegte Rahmenbedingungen

| Thema | Entscheidung |
|---|---|
| Offline | Die App wird auf der Baustelle ohne Netz neu geöffnet – Erfassung muss dann funktionieren. |
| Adressen | Lizenzbetriebe nutzen eigene Domains mit DNS-Nachweis ([ADR 0022](adr/0022-eigene-domains.md)), keine automatischen Subdomains. |
| Vertragsende | Export, 90 Tage zum Herunterladen, dann löschen, mit Löschnachweis. |
| Instanzen | Vorerst eine App-Instanz (Rate Limits/Caches im Speicher sind ok). |
| iPhone | Mindestens iOS 26. |
| Monitoring | Noch keines vorhanden. |
| Schulung | H5P soll Lernergebnisse pro Person erfassen; ob ein LMS nötig ist, ist offen. |

---

## Phase 1 – vor/im Pilotbetrieb

### A1 · ADR: Offline-Erfassung von Meldungen 🔒
**Status:** erledigt (PR #25): [ADR 0026](adr/0026-offline-erfassung.md) angenommen
**Warum:** Der Service Worker cacht keine Seiten ([sw.js](../apps/web/public/sw.js), Navigation → `offline.html`). Wer die App ohne Netz öffnet, kann keine Meldung erfassen. Die Lösung weicht von [ADR 0017](adr/0017-pwa-offline-push.md) („keine Seiten/Daten im Cache“) ab.
**Umfang:** ADR 0026 schreiben und freigeben lassen. Inhalt:
- Statische Erfassungsseite (z. B. `/meldungen/neu`) ohne Serverdaten, vom Service Worker vorab gespeichert; ohne Netz wird sie statt `offline.html` gezeigt.
- Auf dem Gerät gespeichert (IndexedDB): `ownerId`, Liste aktiver Baustellen **nur Nummer + Name** (keine Adressen, keine Kundennamen), Zeitstempel. Erneuert bei jedem Online-Besuch; gelöscht beim Abmelden.
- Begründung Datensparsamkeit, Verhalten bei abgelaufener Sitzung, iOS 26 / Android (kein Background Sync – Senden nur bei offener App, wie bisher).
**Fertig, wenn:** ADR angenommen, [ADR 0017](adr/0017-pwa-offline-push.md) und [privacy.md](privacy.md) verweisen darauf.

### A2 · Offline-Erfassung umsetzen
**Status:** erledigt (PR #27) · **Voraussetzung:** A1
**Umfang:**
- Erfassungsseite als Client-Komponente, die nur aus IndexedDB liest; vorhandenes `ReportForm` wiederverwenden ([report-form.tsx](../apps/web/src/modules/reports/components/report-form.tsx)).
- Baustellenliste + `ownerId` beim Online-Aufruf von `/meldungen` lokal ablegen; `clearOutbox`-Pfad beim Abmelden erweitern.
- `sw.js`: Seite in den Cache bei `install`, Navigations-Fallback für `/meldungen*`; `VERSION` erhöhen.
**Fertig, wenn:** E2E-Test (Playwright, offline): App kalt starten → Meldung erfassen → online → Meldung kommt genau einmal an. Unit-Tests für Ablage/Löschen der lokalen Daten.

### A3 · Löschfrist für das Audit-Log (12 Monate) 🔒
**Status:** erledigt (PR #23), Frist am 2026-12-16 freigegeben
**Warum:** `audit_log` wird nie gelöscht (nur `SELECT, INSERT` für `app_user`, kein Job). Die DSGVO nennt keine feste Frist, verlangt aber eine festgelegte und begründete (Art. 5 Abs. 1 lit. e, Abs. 2). Orientierung: verbreitete Praxis und Empfehlungen, Protokolldaten nicht länger als etwa ein Jahr aufzubewahren (Fundstelle bestätigt der DSB); § 76 Abs. 4 BDSG (Ende des Folgejahres) gilt nur für Behörden im Strafverfolgungsbereich.
**Umfang (Skill `db-migration`):**
- DELETE-Policy + Grant nur für `job_service`, nur Einträge älter als 12 Monate.
- Löschung im täglichen Job [cleanup-job.ts](../apps/web/src/server/cleanup-job.ts) (Anzahl ins Log, keine Inhalte).
- [privacy.md](privacy.md): Zweck (nur Datenschutzkontrolle, keine Leistungs-/Verhaltenskontrolle), Frist, Hinweis auf Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) bei Betrieben mit Betriebsrat.
**Fertig, wenn:** RLS-Test (App darf nicht löschen, Job nur Alte, nur im eigenen Betrieb), Job-Test, `pnpm db:generate` ohne weitere Migration. Frist mit Datenschutzbeauftragtem bestätigt.

### A4 · Outbox: fremde Einträge (409) nicht endlos wiederholen
**Status:** erledigt (PR #22)
**Warum:** 409 („Foto gehört zu anderer Anmeldung“) steht in `RETRY_STATUS` ([outbox.ts](../apps/web/src/lib/outbox/outbox.ts)). Läuft die Sitzung ab und meldet sich jemand anderes an, bleiben fremde Einträge für immer „wartend“; das Banner in [pwa-client.tsx](../apps/web/src/components/pwa-client.tsx) zählt sie mit.
**Umfang:** Einträge anderer Personen beim Senden überspringen (nicht senden, nicht zählen); nach Rückkehr der ursprünglichen Person weiter senden. Banner zählt nur eigene Einträge.
**Fertig, wenn:** Unit-Test für Personenwechsel auf einem Gerät schlägt vorher fehl, danach grün.

### A5 · Gerätetests Android und iOS 26
**Status:** in Arbeit (Protokoll angelegt mit PR #26, Gerätetests offen): [geraetetests.md](geraetetests.md)
**Umfang:** Testprotokoll `docs/geraetetests.md` anlegen und auf echten Geräten durchgehen:
- Android Chrome: App beenden/Neustart mit wartenden Meldungen; Kamera-Erlaubnis; Push.
- iPhone (iOS 26, Home-Bildschirm): Push, Kamera-Erlaubnis in der Web-App (wird sie wiederholt abgefragt?), Outbox nach mehreren Tagen ohne Nutzung, Kaltstart offline (nach A2).
**Fertig, wenn:** Ergebnisse mit Datum und Geräteversion dokumentiert, gefundene Fehler als eigene Aufgaben eingetragen.

### A6 · Monitoring und Alarm für den Pilot 🔒
**Status:** in Arbeit (Code erledigt mit PR #24; Monitoring-Server am 2026-12-16 freigegeben, Einrichtung vorbereitet in `infra/monitoring/` und [ADR 0027](adr/0027-monitoring-uptime-kuma.md); offen: Server bestellen und nach [operations.md](operations.md#monitoring-server-einrichten) einrichten)
**Warum:** Ohne Alarm fällt nicht auf, wenn Löschjobs oder die App ausfallen. Job-Fehler landen heute nur in `console.error` ([jobs.ts](../apps/web/src/server/jobs.ts)).
**Umfang:**
- **Uptime Kuma** selbst betrieben auf einem **eigenen kleinen Server** (nicht dem App-Server), Prüfung von `/api/health`, Alarm per ntfy oder Mail. (Neuer Server = Kosten, am 2026-12-16 freigegeben.)
- **Job-Pings:** jeder pg-boss-Job meldet nach Erfolg an einen Push-Monitor (Uptime Kuma oder selbst betriebenes Healthchecks); Ausbleiben = Alarm.
- Fehlgeschlagene Jobs zusätzlich an `ALERT_WEBHOOK_URL` melden (wie Backup-Alarm, [operations.md](operations.md)). Neue Env-Variablen in `packages/shared/src/env.ts` und `.env.example`.
- Keine Personendaten in Alarmen.
**Fertig, wenn:** Test für Ping/Alarm-Aufruf (gemockt), [operations.md](operations.md) beschreibt Einrichtung und Reaktion.

### A7 · Sync-Zustand je Eintrag zeigen
**Status:** erledigt (Anzeige ohne `dexie-react-hooks`: gleiche Ereignis-Aktualisierung wie bisher, keine neue Abhängigkeit)
**Warum:** Heute zeigt die App nur die Anzahl wartender Uploads (Banner, Formular) und fehlgeschlagene unter „Dieses Handy“. Wer ohne Netz drei Meldungen abschickt, sieht in „Meine Meldungen“ nicht, welche schon im Büro sind ([offline-und-dateien.md](offline-und-dateien.md)).
**Umfang:** Wartende und fehlgeschlagene eigene Einträge aus der Outbox in „Meine Meldungen“ (und beim Führerscheinfoto) als eigene Zeile mit Zustand zeigen: „Auf dem Handy, wird gesendet“, „Nicht gesendet“ mit nächstem Schritt. Nur Text und Baustellennummer aus dem Eintrag, kein Foto in der Liste. Dafür `useLiveQuery` (`dexie-react-hooks`) prüfen. Outbox-Format bleibt unverändert (Vertrag).
**Fertig, wenn:** Unit-Test für die Zuordnung der Zustände, E2E offline: Meldung erfassen → Zeile „wird gesendet“ → online → Zeile verschwindet, Meldung erscheint genau einmal.

### A8 · Bessere Fotos: Galerie für Meldungen, Vorschaubild, schärfere Live-Aufnahme
**Status:** umgesetzt bis auf den Gerätetest (Android, iPhone, HEIC, Lesbarkeit 4K Führerschein): als Punkt in [geraetetests.md](geraetetests.md) (A5) führen. Freigegeben am 2026-12-17: neue Spalte für das Vorschaubild (Migration 0041/0042, ohne Datenverlust), `sharp` jetzt Laufzeit-Abhängigkeit.
**Warum:** `CameraCapture` nimmt ein Standbild aus dem Videobild (1920×1080, etwa 2 Megapixel, ohne Fokus per Tipp und HDR). Schäden und kleine Schrift (Typenschild, Aufkleber, Führerschein) sind dann schlecht zu erkennen. „Nur Kamera, keine Galerie“ gilt nur für den Führerschein (ADR 0017, Ergänzung 2026-12-17).
**Umfang:**
- Meldungen: Foto wahlweise mit der Kamera-App oder aus der Galerie (`<input type="file" accept="image/*">`). Auf dem Handy dekodieren (`createImageBitmap`, Drehung aus EXIF beachten), auf höchstens 4096 px neu als JPEG erzeugen, dabei fallen EXIF/GPS weg (Test mit Bild mit GPS-Daten). iPhone-HEIC prüfen.
- Vorschaubild (z. B. 480 px) im Hintergrund-Job auf dem Server erzeugen; Listen laden das Vorschaubild, die Detailansicht das Original mit Zoom. Neue Spalte für den Schlüssel des Vorschaubilds (Skill `db-migration`, ohne Datenverlust), `sharp` wird Laufzeit-Abhängigkeit. Löschfristen löschen beide Dateien.
- Führerschein: Live-Aufnahme bleibt, Videobild in 4K anfordern (fällt auf die beste verfügbare Auflösung zurück); Lesbarkeit im Gerätetest (A5) prüfen.
- Outbox-Format bleibt unverändert (eine Datei je Eintrag, Vertrag). Grenze 10 MB je Foto prüfen.
**Fertig, wenn:** Unit-Tests für Neu-Erzeugung ohne EXIF und für Vorschaubild-Job, E2E Meldung mit Galeriefoto, Gerätetest auf Android und iPhone, [privacy.md](privacy.md) aktualisiert.

---

## Phase 2 – vor dem zweiten Betrieb / Lizenzbetrieb

### B1 · ADR + Umsetzung: Vertragsende eines Betriebs 🔒
**Status:** offen
**Warum:** Art. 28 Abs. 3 lit. g DSGVO (Rückgabe/Löschung nach Ende der Auftragsverarbeitung). Heute kein Ablauf im Repo.
**Umfang:**
- ADR: Status `terminated` (nur Admins können sich anmelden, nur Export-Seite), Export-Format (JSON/CSV + Fotos als ZIP), 90 Tage Download über signierte URL, danach Löschung.
- Export-Job (pg-boss) schreibt ZIP in den Object Storage; Download im Audit-Log.
- Lösch-Job: Betrieb in der DB (Kaskade), alle Storage-Präfixe, Domain/Zertifikat.
- Löschnachweis beim Betreiber ohne Personendaten (Betriebs-ID, Datum, Anzahlen) + Hinweis, bis wann die Daten noch in Backups liegen ([backup.md](backup.md)).
- Führerschein-Nachweise (3 Jahre Aufbewahrung) müssen im Export enthalten sein.
- Betreiber-Oberfläche: Kündigen, Status, Nachweis abrufen.
**Fertig, wenn:** RLS-Tests, Job-Tests (Export vollständig, Löschung restlos inkl. Storage), Doku in [operations.md](operations.md) und [privacy.md](privacy.md).

### B2 · Use-Case-Schicht: Modulprüfung in die Services
**Status:** erledigt (`withModule` in `server/module-guard.ts`, in allen Service-Funktionen von `reports`, `license-check` und `announcements`; Test `server/module-guard.test.ts`)
**Warum:** Der Modulschalter wird nur in Seiten/Actions/Routen geprüft (`requireModule`, `tenantModules`), nicht in `modules/*/service.ts`. Ein späterer MCP-Adapter würde ihn umgehen.
**Umfang:** Hilfsfunktion zur Modulprüfung innerhalb von `withTenant`; in allen Service-Funktionen von `reports` und `license-check` aufrufen. Seiten behalten `requireModule` für die 404-Antwort.
**Fertig, wenn:** Tests: jede Service-Funktion lehnt bei ausgeschaltetem Modul ab.

### B3 · Inline-Datenbankzugriffe aus Seiten und Actions herauslösen
**Status:** erledigt: Protokoll [server/audit-view.ts](../apps/web/src/server/audit-view.ts), Team [server/team.ts](../apps/web/src/server/team.ts), Importe [server/imports.ts](../apps/web/src/server/imports.ts), Push-Abos [server/push-subscriptions.ts](../apps/web/src/server/push-subscriptions.ts), Betriebsname im Führerschein-Nachweis in `exportOverview`. In `app/**` gibt es kein `withTenant`/`writeAudit` mehr (PR #75).
**Umfang:** Abfragen und `writeAudit` in Server-Module verschieben:
- [team/page.tsx](../apps/web/src/app/team/page.tsx), [team/actions.ts](../apps/web/src/app/team/actions.ts) (`createUser`, `createInvite`, `resetLogin`) → [server/team.ts](../apps/web/src/server/team.ts)
- [verwaltung/importe/page.tsx](../apps/web/src/app/verwaltung/importe/page.tsx) → neues Server-Modul
- [server/push-actions.ts](../apps/web/src/server/push-actions.ts) → Service-Funktionen, Action nur noch Adapter
Signatur wie bisher `(db, ctx, input)`; Berechtigung (`authorize`) innerhalb der Funktion.
**Fertig, wenn:** Verhalten unverändert (bestehende Tests grün), neue Service-Tests für Rechte.

### B4 · Strukturregel für die Use-Case-Schicht
**Status:** erledigt (Strukturtest `app/use-case-layer.test.ts`, Regel in AGENTS.md) · **Voraussetzung:** B3
**Umfang:** Biome-Regel oder Strukturtest: `withTenant` und `writeAudit` nicht in `apps/web/src/app/**`. Regel in [AGENTS.md](../AGENTS.md) ergänzen.
**Fertig, wenn:** Test/Lint schlägt bei einem Verstoß fehl.

### B5 · Einheitliche Rollenprüfung
**Status:** erledigt (Regel in [architecture.md](architecture.md#rollenprüfung-regel), Test `server/roles.test.ts`, Seiten ohne Recht zeigen `NoAccess`)
**Umfang:** Für jede Service-Funktion festlegen, ob sie `authorize` selbst aufruft (Regel: Funktionen, die fremde Daten lesen oder ändern, immer). Seiten mit `requireUser()` + `can()` ([baustellen](../apps/web/src/app/baustellen/page.tsx), [importe](../apps/web/src/app/verwaltung/importe/page.tsx), [protokoll](../apps/web/src/app/verwaltung/protokoll/page.tsx)) vereinheitlichen.
**Fertig, wenn:** Regel in [architecture.md](architecture.md) dokumentiert, Tests je Rolle.

### B6 · Content-Security-Policy mit Nonces
**Status:** erledigt (Proxy `apps/web/src/proxy.ts`, `lib/csp.ts`)
**Warum:** `script-src 'unsafe-inline'` ersetzt durch Nonce.
**Fertig, wenn:** CSP ohne `unsafe-inline` für Skripte, E2E grün, Header-Test.

### B7 · Upload-Kontingent pro Person
**Status:** erledigt (60 Uploads je Person in 10 Minuten, `server/uploads.ts`)
**Umfang:** Rate Limit für `/api/meldungen` und `/api/fuehrerschein/fotos` pro Person (bis 10 MB je Foto). Antwort 429; die Outbox wiederholt 429 bereits.
**Fertig, wenn:** Test für Limit und Retry-Verhalten.

### B8 · `domain.ts` für den Client absichern
**Status:** erledigt (Strukturtest `modules/domain-imports.test.ts`)
**Warum:** `modules/*/domain.ts` wird von Client- und Server-Code importiert. Gerät dort Server-Code hinein, landet er im Browser-Bundle.
**Umfang:** Strukturtest: `domain.ts` importiert nur `zod`/`@malerhub/shared`/Typen.

### B9 · Onboarding-Anleitung „eigene Domain“
**Status:** erledigt (Abschnitt „Eigene Adresse für einen Betrieb einrichten“ in [operations.md](operations.md))
**Umfang:** In [operations.md](operations.md): DNS-Einträge, Prüfung, Hinweis „nach Domainwechsel braucht jede Person einen neuen Einladungslink (Passkeys)“, Microsoft-Umleitungs-URI.

---

### B10 · PR 2: WinWorker-Import erweitern (vom Menschen freigegeben)

**Stand:** PR 2a (Daten) umgesetzt: Analyse ([winworker-analyse.md](winworker-analyse.md), Abschnitt 4a), Vertrag v1.1, Sync, Tabellen, Zuordnung im Team, Service-Funktionen, [ADR 0032](adr/0032-adresse-fuer-eingeplante-baustellen.md). PR 2b (Ansichten) umgesetzt: Heute auf der Baustelle, Meine Woche (`/baustellen/meine`), Ansprechpartner, Reiter Leistungen und Material mit „Fehlt“; Auskunft („Meine Daten herunterladen“) enthält Zuordnung und eigene Einteilung (erledigt). Offen: Nachträge klären.

Einteilung und Ansprechpartner dürfen übernommen werden. Die Baustellenadresse wird künftig im Projekt in WinWorker gepflegt.

1. Import-Vertrag additiv erweitern (neue Entitäten, alte Sync-Dienste schicken sie nicht; Reihenfolge: erst App, dann Sync): Einteilung (`Projekte.RessourcenEinteilung`), Ansprechpartner der Baustelle (`Projekte.lKundeASP` → `Adressen.Ansprechpartner`, nur Name und Telefon), Leistungen (`Positionen.AngPos`/`AngPos_Text`, ohne Preise), Material je Baustelle (`AngPos_Material`).
2. ~~Ansichten: „Heute / Meine Woche“, Reiter Leistungen, Material, Ansprechpartner auf der Baustellenseite~~ (erledigt in PR 2b).
3. ~~Vorher Spalten in der Testkopie prüfen~~ (erledigt: `MitarbeiterEinteilung` ist eine ungenutzte Sammelbuchung, gepflegt wird `RessourcenEinteilung`).
4. Danach: Materialliste abhaken bestellt/geliefert (M4), PDF je Baustelle (M6), Büro-Übersicht (B6), Wochenplan (B7), Geräte (B8).

### B11 · Offen aus PR 1 (Meldungen, Baustellenseite, Erinnerungen)

- Baustellen sehen Straße und PLZ nicht (Wohnadressen von Privatkunden, ADR 0024). Deshalb gab es „Navigation starten“ nur für Büro, Geschäftsführung und Admin. **Entschieden (ADR 0032):** eingeplante Mitarbeitende sehen Adresse und Navigation (heute bis +7 Tage); die Daten sind seit PR 2a da, die Ansichten folgen in PR 2b.
- Anzeigepflicht (VOB/B): Das Büro bekommt heute nur einen Hinweis zu Bedenken, Behinderung und Zusatzleistung. Eine Frist mit Wiedervorlage und ein Schreiben als PDF sind Folgeaufgaben.

## Phase 3 – später

### C1 · MCP-Zugang umsetzen
**Status:** offen · **Voraussetzung:** B2–B5, Fachdaten vorhanden
**Umfang:** Nach [ADR 0023](adr/0023-mcp-server.md). Werkzeuge rufen ausschließlich Use-Case-Funktionen auf; Scope → Permission; Audit je Aufruf; Rate Limit pro Person. Vorher Versionen/Spezifikation neu prüfen, `security-review` vor Merge.

### C2 · ADR: Lernnachweise pro Person (Ausnahme Leistungskontrolle) 🔒
**Status:** offen
**Warum:** Lernergebnisse pro Person widersprechen der Regel „Keine Leistungs-/Verhaltenskontrolle“ in [AGENTS.md](../AGENTS.md). LMS-Daten sind mitbestimmungspflichtig (§ 87 Abs. 1 Nr. 6 BetrVG).
**Umfang:** ADR mit enger Ausnahme, z. B. nur Pflichtunterweisungen; gespeichert nur „abgeschlossen am / bestanden ja-nein“ (keine Punkte, Versuche, Bearbeitungsdauer); Zweckbindung (nicht zur Beurteilung); Zugriff, Löschfrist; Hinweis Betriebsvereinbarung. Danach AGENTS.md und [privacy.md](privacy.md) anpassen.
**Fertig, wenn:** Entscheidung vom Menschen freigegeben, ggf. mit Datenschutzbeauftragtem.

### C3 · H5P ohne LMS (Prototyp)
**Status:** offen · **Voraussetzung:** C2
**Umfang:**
- Inhalte extern erstellen (z. B. Lumi, h5p.org), in MalerHub mit dem Player `h5p-standalone` abspielen – **Lizenz des Players vorher prüfen**.
- Player auf eigener Origin bzw. in Sandbox-iframe (heutige CSP lässt keine Fremdskripte zu).
- xAPI-Ereignis „abgeschlossen“ im Browser auswerten, nur den Abschluss speichern (Modul `training`, Skill `neues-modul`).
**Entscheidungshilfe LMS:** Node-H5P-Server (`@lumieducation/h5p-server`) ist GPL-3.0; Moodle/ILIAS sind eigene Systeme mit eigenem Betrieb – erst bei vielen Kursen/Zertifikaten sinnvoll.

### C4 · Fehler-Tracking 🔒
**Status:** offen
**Umfang:** GlitchTip (MIT, Sentry-SDK) selbst betrieben – oder Bugsink (EU, Polyform Shield). Keine Personendaten (`sendDefaultPii: false`, Scrubbing).

### C5 · Eigener Job-Worker
**Status:** offen · **Auslöser:** mehr als eine App-Instanz oder Jobs bremsen Anfragen
**Umfang:** Gleicher Code, eigener Container mit `JOBS_ENABLED=true`, Web-Container mit `false`. Rate Limits dann auf Postgres umstellen ([rate-limit.ts](../apps/web/src/server/rate-limit.ts)).

---

## Auslöser für eine Aufteilung in zwei Apps

Erst prüfen, wenn mindestens einer eintritt: zweiter Client außer der PWA mit eigenem Release-Zyklus (native App, Partner-API) · Jobs/Uploads bremsen messbar trotz eigenem Worker (C5) · mehrere Instanzen mit unterschiedlichem Lastprofil · getrennte Teams für Frontend und Backend · MCP- oder Partner-Last, die eigenes Hosting erzwingt.
