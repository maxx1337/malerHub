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
| Monitoring | Noch keines vorhanden. |
| Schulung | H5P soll Lernergebnisse pro Person erfassen; ob ein LMS nötig ist, ist offen. |

---

## Phase 1: vor/im Pilotbetrieb

### A5 · Gerätetests Android und iOS 26
**Status:** in Arbeit (Protokoll angelegt mit PR #26, Gerätetests offen): [geraetetests.md](geraetetests.md)
**Umfang:** Protokoll [geraetetests.md](geraetetests.md) auf echten Geräten durchgehen:
- Android Chrome: App beenden/Neustart mit wartenden Meldungen; Kamera-Erlaubnis; Push.
- iPhone (iOS 26, Home-Bildschirm): Push, Kamera-Erlaubnis in der Web-App (wird sie wiederholt abgefragt?), Outbox nach mehreren Tagen ohne Nutzung, Kaltstart offline.
- Fotos (G12): Galerie, Kamera-App, HEIC, Lesbarkeit des Führerscheins in 4K.
- Bild am Aushang (G13): Kamera, Galerie, ohne Netz.
**Fertig, wenn:** Ergebnisse mit Datum und Geräteversion dokumentiert, gefundene Fehler als eigene Aufgaben eingetragen.

### A6 · Monitoring und Alarm für den Pilot 🔒
**Status:** in Arbeit (Code erledigt mit PR #24; Monitoring-Server am 2026-12-16 freigegeben, Einrichtung vorbereitet in `infra/monitoring/` und [ADR 0027](adr/0027-monitoring-uptime-kuma.md); offen: Server bestellen und nach [operations.md](operations.md#monitoring-server-einrichten) einrichten)
**Warum:** Ohne Alarm fällt nicht auf, wenn Löschjobs oder die App ausfallen. Die App meldet Läufe und Fehler schon ([jobs.ts](../apps/web/src/server/jobs.ts)), die Gegenstelle fehlt noch.
**Umfang:**
- **Uptime Kuma** selbst betrieben auf einem **eigenen kleinen Server** (nicht dem App-Server), Prüfung von `/api/health`, Alarm per ntfy oder Mail. (Neuer Server = Kosten, am 2026-12-16 freigegeben.)
- **Job-Pings:** jeder pg-boss-Job meldet nach Erfolg an einen Push-Monitor (Uptime Kuma oder selbst betriebenes Healthchecks); Ausbleiben = Alarm.
- Fehlgeschlagene Jobs zusätzlich an `ALERT_WEBHOOK_URL` melden (wie Backup-Alarm, [operations.md](operations.md)). Neue Env-Variablen in `packages/shared/src/env.ts` und `.env.example`.
- Keine Personendaten in Alarmen.
**Fertig, wenn:** Test für Ping/Alarm-Aufruf (gemockt), [operations.md](operations.md) beschreibt Einrichtung und Reaktion.

## Phase 2: vor dem zweiten Betrieb / Lizenzbetrieb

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
