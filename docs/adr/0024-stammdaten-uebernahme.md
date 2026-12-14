# 0024 Übernahme der WinWorker-Stammdaten: Kunden und Baustellen

**Status:** angenommen (2026-12-14). Ergänzt [0010](0010-winworker-readonly.md), [0013](0013-winworker-sync-vertrag.md), [0016](0016-import-api.md), [0019](0019-hintergrund-jobs.md).

**Kontext:** Die Import-API legt vollständige Schnappschüsse nur im Staging ab (JSONB, für die App nicht lesbar). Für Baustellen-Ansicht, spätere Module (Meldungen, Material, Zeiten) und den MCP-Server ([0023](0023-mcp-server.md)) braucht die App typisierte Tabellen mit RLS.

**Entscheidung:**
- **Fachtabellen `customers` und `sites`** mit `tenant_id`, `external_id` (eindeutig je Betrieb) und den Feldern aus Vertrag v1. Mitarbeitende und Material folgen gesondert (Mitarbeitende brauchen eine Zuordnung zu `users`, das sind Personendaten; Material kommt mit dem Modul).
- **Quelle ist allein WinWorker.** Die App schreibt nicht (`app_user` hat nur SELECT, auch Admin). Geschrieben wird nur vom **Job `winworker-apply`** (Rolle `job_service`, je Betrieb): neuester vollständiger, noch nicht übernommener Lauf (`import_runs.applied_at` ist leer) → Upsert über `(tenant_id, external_id)`, nur echte Änderungen (`updated_at` bleibt sonst gleich). Pro Entität eine Transaktion, Kunden vor Baustellen. Zeilen, die nicht zum Vertrag passen, werden übersprungen und nur gezählt.
- **Fehlt ein Eintrag im neuen Stand, wird er inaktiv gesetzt, nie gelöscht** (spätere Module verweisen darauf); taucht er wieder auf, wird er wieder aktiv. `job_service` hat kein DELETE. Zurückgehaltene Läufe (`held`) bleiben liegen, bis ein Admin sie freigibt.
- **Auslöser:** sofort, wenn die Import-API einen Lauf als `complete` meldet oder ein Admin einen `held`-Lauf freigibt (gedrosselt, 10 s); zusätzlich alle 15 Minuten als Sicherheitsnetz.
- **Kein Fremdschlüssel Baustelle → Kunde:** Kunden und Baustellen kommen in getrennten Läufen und in beliebiger Reihenfolge. Verknüpft wird beim Lesen über `sites.customer_external_id` = `customers.external_id` im selben Betrieb.
- **Sichtbarkeit (RLS):** Admin, Büro und Geschäftsführung sehen alle Baustellen und Kunden des Betriebs. Baustelle (`worker`) sieht nur **aktive** Baustellen und **keine Kunden** (Kundennamen können Privatpersonen sein). Eine Zuordnung „meine Baustellen“ gibt es noch nicht; bis dahin sieht die Baustelle alle aktiven Baustellen des eigenen Betriebs (Ort und Bezeichnung, keine Personendaten).
- **Recht `sites.view`** für alle Rollen; Seite `/baustellen` mit Suche (Nummer, Name, Ort, Straße), Büro optional mit abgeschlossenen.

**Folgen:**
- Migrationen 0025/0026; `import_runs.applied_at`; `job_service` liest Staging-Zeilen nur von vollständigen Läufen.
- Die Seite „WinWorker-Importe“ zeigt, wann ein Stand in die App übernommen wurde.
- Offen: Löschfrist für inaktive Kunden (Namen von Privatpersonen), Zuordnung Mitarbeitende ↔ Personen, „meine Baustellen“, Navigation zur Baustelle.
