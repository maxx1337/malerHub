# 0024 Übernahme der WinWorker-Stammdaten: Kunden und Baustellen

**Status:** angenommen (2026-12-14). Ergänzt [0010](0010-winworker-readonly.md), [0013](0013-winworker-sync-vertrag.md), [0016](0016-import-api.md), [0019](0019-hintergrund-jobs.md).

**Kontext:** Die Import-API legt vollständige Schnappschüsse nur im Staging ab (JSONB, für die App nicht lesbar). Für Baustellen-Ansicht, spätere Module (Meldungen, Material, Zeiten) und den MCP-Server ([0023](0023-mcp-server.md)) braucht die App typisierte Tabellen mit RLS.

**Entscheidung:**
- **Fachtabellen `customers` und `sites`** mit `tenant_id`, `external_id` (eindeutig je Betrieb) und den Feldern aus Vertrag v1. Mitarbeitende und Material folgen gesondert (Mitarbeitende brauchen eine Zuordnung zu `users`, das sind Personendaten; Material kommt mit dem Modul).
- **Quelle ist allein WinWorker.** Die App schreibt nicht (`app_user` hat nur SELECT, auch Admin). Geschrieben wird nur vom **Job `winworker-apply`** (Rolle `job_service`, je Betrieb): neuester vollständiger, noch nicht übernommener Lauf (`import_runs.applied_at` ist leer) → Upsert über `(tenant_id, external_id)`, nur echte Änderungen (`updated_at` bleibt sonst gleich). Pro Entität eine Transaktion, Kunden vor Baustellen. Zeilen, die nicht zum Vertrag passen, werden übersprungen und nur gezählt. Ein Fehler in einem Betrieb hält die anderen nicht auf (gezählt, im Log nur die Fehlerart; der nächste Lauf versucht es erneut).
- **Sperre gegen Wettrennen:** Der Job sperrt den Lauf (`FOR UPDATE`) bis zum Commit. Ein neuer vollständiger Lauf oder eine Freigabe, die ihn samt Staging-Zeilen löschen will, wartet so lange. Sonst sähe „fehlt im Stand“ plötzlich keine Zeilen mehr und würde alles inaktiv setzen. Zusätzlich rollt der Job zurück, wenn `applied_at` am Ende nicht genau einen Lauf trifft.
- **Fehlt eine Baustelle im neuen Stand, wird sie inaktiv gesetzt, nie gelöscht** (spätere Module verweisen darauf); taucht sie wieder auf, wird sie wieder aktiv. Kein DELETE auf `sites`.
- **Fehlt ein Kunde im neuen Stand, wird er gelöscht.** WinWorker schickt nur Kunden mit aktiver Baustelle; ohne aktive Baustelle gibt es keinen Zweck, den Namen (oft Privatpersonen) aufzubewahren. Das entspricht dem bisherigen Staging-Verhalten (nur neuester Stand). Inaktive Baustellen zeigen dann keinen Kunden mehr.
- Zurückgehaltene Läufe (`held`) bleiben liegen, bis ein Admin sie freigibt. Ein neuer vollständiger Lauf verwirft einen älteren zurückgehaltenen (Import-API), eine veraltete Freigabe ist damit nicht möglich.
- **Auslöser:** sofort, wenn die Import-API einen Lauf als `complete` meldet oder ein Admin einen `held`-Lauf freigibt; zusätzlich alle 15 Minuten als Sicherheitsnetz. Queue-Regel `stately` (höchstens ein wartender und ein laufender Job): Anstoßen während eines Laufs reiht genau einen Folgelauf ein, es geht nichts verloren (z. B. Baustellen kurz nach den Kunden).
- **Kein Fremdschlüssel Baustelle → Kunde:** Kunden und Baustellen kommen in getrennten Läufen und in beliebiger Reihenfolge. Verknüpft wird beim Lesen über `sites.customer_external_id` = `customers.external_id` im selben Betrieb.
- **Sichtbarkeit (RLS):** Admin, Büro und Geschäftsführung sehen alle Baustellen und Kunden des Betriebs. Baustelle (`worker`) sieht nur **aktive** Baustellen und **keine Kunden** (Kundennamen können Privatpersonen sein).
- **Adressen für die Baustelle:** Eine Zuordnung „meine Baustellen“ gibt es noch nicht. Bis dahin zeigt die App der Baustelle nur Nummer, Bezeichnung, Ort und Zeitraum, **ohne Straße und PLZ** (bei Privatkunden die Wohnadresse), und sucht für sie nicht nach der Straße. Das ist nur in der App-Schicht umgesetzt (Spalten-Rechte gelten je DB-Rolle, nicht je App-Rolle); mit der Zuordnung wird es per RLS auf die eigenen Baustellen begrenzt.
- **Protokoll:** Zeigt die Liste Kundennamen an (Büro, Geschäftsführung, Admin), wird ein Audit-Eintrag `view`/`customer` geschrieben, nur mit der Anzahl.
- **Recht `sites.view`** für alle Rollen; Seite `/baustellen` mit Suche (Nummer, Name, Ort, Straße), Büro optional mit abgeschlossenen.

**Folgen:**
- Migrationen 0025/0026; `import_runs.applied_at`; `job_service` liest Staging-Zeilen nur von vollständigen Läufen.
- Die Seite „WinWorker-Importe“ zeigt, wann ein Stand in die App übernommen wurde.
- Offen: Zuordnung Mitarbeitende ↔ Personen, „meine Baustellen“ (dann Adresse für die eigene Baustelle und Navigation). **Umgesetzt in [ADR 0032](0032-adresse-fuer-eingeplante-baustellen.md):** eingeplante Mitarbeitende sehen Straße, PLZ und Ansprechpartner (heute bis +7 Tage).
