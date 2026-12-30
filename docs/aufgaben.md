# Aufgaben

Offene Aufgaben (Ursprung: Architektur-Analyse vom 2026-12-15). Grundsatzentscheidung: **integrierter Next.js-Ansatz bleibt**; die Fachlogik wird innerhalb des Repos in eine einheitliche Use-Case-Schicht gezogen. Eine Aufteilung in zwei Apps erst bei den Auslösern unten.

**So arbeiten:** Eine Aufgabe = ein Issue = ein Branch/PR ([arbeitsablauf.md](arbeitsablauf.md)). Status hier pflegen (`offen` → `in Arbeit`); Erledigtes entfernen (nachzulesen im [CHANGELOG](../CHANGELOG.md) und in den PRs). Für jede Aufgabe gilt die Definition of Done aus [AGENTS.md](../AGENTS.md). 🔒 = vorher den Menschen fragen (Schema mit Datenverlust, neue Dienste mit Kosten, Personendaten, RLS-Grundprinzipien, Abweichung von Regeln).

## Festgelegte Rahmenbedingungen

| Thema | Entscheidung |
|---|---|
| Offline | Die App wird auf der Baustelle ohne Netz neu geöffnet – Erfassung muss dann funktionieren. |
| Adressen | Lizenzbetriebe nutzen eigene Domains mit DNS-Nachweis ([ADR 0022](adr/0022-eigene-domains.md)), keine automatischen Subdomains. |
| Vertragsende | Export, 90 Tage zum Herunterladen, dann löschen, mit Löschnachweis. |
| Instanzen | Vorerst eine App-Instanz (Rate Limits/Caches im Speicher sind ok). |
| iPhone | Mindestens iOS 26. |
| Monitoring | Kein eigener Server. Dienst für Cron-Überwachung und Prüfung von `/api/health` ([operations.md](operations.md#überwachung-und-alarm)). |
| Schulung | SCORM-Pakete oder eigener Text mit Quiz, kein LMS, kein H5P ([ADR 0035](adr/0035-sicherheitsunterweisung.md)). |

---

## Phase 1: vor/im Pilotbetrieb

### A5 · Gerätetests Android und iOS 26
**Status:** in Arbeit (Protokoll angelegt mit PR #26, Gerätetests offen): [geraetetests.md](geraetetests.md)
**Umfang:** Protokoll [geraetetests.md](geraetetests.md) auf echten Geräten durchgehen:
- Android Chrome: App beenden/Neustart mit wartenden Meldungen; Kamera-Erlaubnis; Push.
- iPhone (iOS 26, Home-Bildschirm): Push, Kamera-Erlaubnis in der Web-App (wird sie wiederholt abgefragt?), Outbox nach mehreren Tagen ohne Nutzung, Kaltstart offline.
- Fotos (G12): Galerie, Kamera-App, HEIC, Lesbarkeit des Führerscheins in 4K.
- Bild am Aushang (G13): Kamera, Galerie, ohne Netz.
- Lernpaket und Unterschrift (G14).
**Fertig, wenn:** Ergebnisse mit Datum und Geräteversion dokumentiert, gefundene Fehler als eigene Aufgaben eingetragen.

### A6 · Alarm für den Pilot
**Status:** in Arbeit (App und Backup melden sich schon, der eigene Monitoring-Server ist verworfen, [ADR 0039](adr/0039-einfacher-server.md))
**Warum:** Ohne Alarm fällt nicht auf, wenn App, Backup oder Lösch-Jobs ausfallen.
**Umfang:** In der Produktion einrichten und einmal auslösen:
- `BACKUP_PING_URL` und Überwachung von `/api/health` ([server.md](server.md#malerhub-installieren), Schritt 3).
- Prüfen, ob ein Alarm je Job (`ALERT_WEBHOOK_URL`, `JOB_PING_URLS`) nötig ist ([operations.md](operations.md#überwachung-und-alarm)). Neuer Dienst mit Kosten: 🔒.
**Fertig, wenn:** ein absichtlich ausgelöster Alarm auf dem Handy angekommen ist.

### A7 · Server fertig erproben
**Status:** in Arbeit (`server/` ist der einzige Aufbau und läuft auf dem ersten echten Server, [ADR 0041](adr/0041-instanz-je-compose-datei.md))
**Umfang:**
- Auf dem echten Server durchspielen, soweit noch nicht geschehen: Neustart ohne Eingriff, Zugriff über IPv6 (Rate Limit je Anschluss), ein Auslieferungsschritt samt Rückweg, Wiederherstellung auf einem neuen Server.
- Führerscheinfotos verschlüsseln (Issue #125), vor den ersten echten Fotos.
- Eigener GitHub-Runner (Bedingungen in [ADR 0041](adr/0041-instanz-je-compose-datei.md)).
**Fertig, wenn:** eine Wiederherstellung auf einem neuen Server geklappt hat und #125 umgesetzt ist.

## Phase 2: vor dem zweiten Betrieb / Lizenzbetrieb

### B1 · ADR + Umsetzung: Vertragsende eines Betriebs 🔒
**Status:** offen
**Warum:** Art. 28 Abs. 3 lit. g DSGVO (Rückgabe/Löschung nach Ende der Auftragsverarbeitung). Heute kein Ablauf im Repo.
**Umfang:**
- ADR: Status `terminated` (nur Admins können sich anmelden, nur Export-Seite), Export-Format (JSON/CSV + Fotos als ZIP), 90 Tage Download über signierte URL, danach Löschung.
- Export-Job (pg-boss) schreibt ZIP in den Object Storage; Download im Audit-Log.
- Lösch-Job: Betrieb in der DB (Kaskade), alle Storage-Präfixe, Domain/Zertifikat.
- Löschnachweis beim Provider ohne Personendaten (Betriebs-ID, Datum, Anzahlen) + Hinweis, bis wann die Daten noch in Backups liegen ([backup.md](backup.md)).
- Führerschein-Nachweise (3 Jahre Aufbewahrung) müssen im Export enthalten sein.
- Provider-Oberfläche: Kündigen, Status, Nachweis abrufen.
**Fertig, wenn:** RLS-Tests, Job-Tests (Export vollständig, Löschung restlos inkl. Storage), Doku in [operations.md](operations.md) und [privacy.md](privacy.md).

### B10 · WinWorker-Daten weiter nutzen
**Status:** offen (Import, Ansichten „Heute“/„Meine Woche“, Leistungen, Material, Ansprechpartner sind umgesetzt, [ADR 0032](adr/0032-adresse-fuer-eingeplante-baustellen.md))
- Nachträge auf der Baustelle zeigen? (Büro fragen, [winworker-analyse.md](winworker-analyse.md), Abschnitt 4a)
- Materialliste abhaken bestellt/geliefert (M4), PDF je Baustelle (M6), Büro-Übersicht (B6), Wochenplan (B7), Geräte (B8).

### B11 · Anzeigepflicht (VOB/B)
**Status:** offen
Das Büro bekommt heute nur einen Hinweis zu Bedenken, Behinderung und Zusatzleistung. Frist mit Wiedervorlage und ein Schreiben als PDF fehlen.

## Phase 3: später

### C1 · MCP-Zugang umsetzen
**Status:** offen
**Umfang:** Nach [ADR 0023](adr/0023-mcp-server.md). Werkzeuge rufen ausschließlich Use-Case-Funktionen auf; Scope → Permission; Audit je Aufruf; Rate Limit pro Person. Vorher Versionen/Spezifikation neu prüfen, `security-review` vor Merge.

### C4 · Fehler-Tracking 🔒
**Status:** offen
**Umfang:** GlitchTip (MIT, Sentry-SDK) selbst betrieben – oder Bugsink (EU, Polyform Shield). Keine Personendaten (`sendDefaultPii: false`, Scrubbing).

### C5 · Eigener Job-Worker
**Status:** offen · **Auslöser:** mehr als eine App-Instanz oder Jobs bremsen Anfragen
**Umfang:** Gleicher Code, eigener Container mit `JOBS_ENABLED=true`, Web-Container mit `false`. Rate Limits dann auf Postgres umstellen ([rate-limit.ts](../apps/web/src/server/rate-limit.ts)).

---

## Auslöser für eine Aufteilung in zwei Apps

Erst prüfen, wenn mindestens einer eintritt: zweiter Client außer der PWA mit eigenem Release-Zyklus (native App, Partner-API) · Jobs/Uploads bremsen messbar trotz eigenem Worker (C5) · mehrere Instanzen mit unterschiedlichem Lastprofil · getrennte Teams für Frontend und Backend · MCP- oder Partner-Last, die eigenes Hosting erzwingt.
