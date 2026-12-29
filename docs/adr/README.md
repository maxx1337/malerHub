# Architekturentscheidungen (ADR)

Kurz, eine Datei pro Entscheidung: `NNNN-titel.md` mit Status, Kontext, Entscheidung, Folgen.
Neue Entscheidung = neue Datei; alte nicht umschreiben, sondern als „ersetzt durch NNNN“ markieren.
Bis zum ersten Produktivbetrieb dürfen überholte ADRs korrigiert oder entfernt werden (Nummern werden nicht neu vergeben; 0004 ist in 0014 und 0015 aufgegangen).

| Nr. | Entscheidung | Status |
|---|---|---|
| 0001 | [Monorepo mit pnpm workspaces](0001-monorepo-pnpm.md) | angenommen |
| 0002 | [Kein Supabase](0002-kein-supabase.md) | angenommen |
| 0003 | [PGlite für lokale Entwicklung und Tests](0003-pglite-dev-und-tests.md) | angenommen |
| 0005 | [RLS zusätzlich zur App-Autorisierung](0005-rls-zusaetzlich.md) | angenommen |
| 0006 | [Drizzle ORM mit versionierten Migrationen](0006-drizzle.md) | angenommen |
| 0007 | [Biome für Lint und Format](0007-biome.md) | angenommen |
| 0008 | [Self-Hosting in Deutschland (Docker Compose, Caddy)](0008-selfhosting.md) | angenommen |
| 0009 | [Kein Code aus Riffado/OpenPlaud](0009-kein-agpl-code.md) | angenommen |
| 0010 | [WinWorker nur lesend über Sync-Dienst](0010-winworker-readonly.md) | angenommen |
| 0011 | [Rollen als feste Referenztabelle](0011-rollen.md) | angenommen |
| 0012 | [TypeScript 6.0 statt 7.0](0012-typescript-6.md) | angenommen |
| 0013 | [WinWorker-Sync: Schnappschuss-Vertrag und Schreibschutz](0013-winworker-sync-vertrag.md) | angenommen |
| 0014 | [Anmeldung: Better Auth auf users, Rolle auth_service, Einladung per Link](0014-anmeldung.md) | angenommen |
| 0015 | [Microsoft-Anmeldung (Entra) pro Betrieb](0015-entra-pro-betrieb.md) | angenommen |
| 0016 | [Import-API: API-Schlüssel, Rolle import_service, Staging](0016-import-api.md) | angenommen |
| 0017 | [PWA: eigener Service Worker, Upload-Outbox, Web Push](0017-pwa-offline-push.md) | angenommen |
| 0018 | [Backups mit pgBackRest, pg_dump und Restore-Test](0018-backups-pgbackrest.md) | angenommen |
| 0019 | [Hintergrund-Jobs, Fotospeicher und Mail-Adapter](0019-hintergrund-jobs.md) | angenommen |
| 0020 | [Mailversand per SMTP](0020-mailversand-smtp.md) | angenommen |
| 0021 | [Betreiber-Oberfläche: eigene Konten, eigene Adresse, Rolle operator_service](0021-betreiber-oberflaeche.md) | angenommen |
| 0022 | [Eigene Adresse pro Betrieb (Custom Domain)](0022-eigene-domains.md) | angenommen |
| 0023 | [MCP-Server für KI-Assistenten](0023-mcp-server.md) | angenommen (Konzept, Bau später) |
| 0024 | [Übernahme der WinWorker-Stammdaten: Kunden und Baustellen](0024-stammdaten-uebernahme.md) | angenommen |
| 0025 | [Modul Meldungen (Mangel, Schaden, Material)](0025-meldungen.md) | angenommen |
| 0026 | [Offline-Erfassung von Meldungen](0026-offline-erfassung.md) | angenommen |
| 0027 | [Monitoring mit Uptime Kuma und ntfy auf eigenem Server](0027-monitoring-uptime-kuma.md) | angenommen |
| 0028 | [Modul Aushänge (Infos vom Büro an alle)](0028-aushaenge.md) | angenommen |
| 0029 | [Ruhezeiten für Benachrichtigungen](0029-ruhezeiten.md) | angenommen |
| 0030 | [Base UI für Bedienmuster, shadcn/ui als Vorlage](0030-base-ui-und-shadcn.md) | angenommen |
| 0031 | [Konfigurierbare Rechte: freischalten pro Rolle und Person](0031-konfigurierbare-rechte.md) | angenommen |
| 0032 | [Adresse und Ansprechpartner für eingeplante Baustellen](0032-adresse-fuer-eingeplante-baustellen.md) | angenommen |
| 0033 | [Betreiber-Übersicht: Jobs, Zeitpläne, Sync-Läufe, System](0033-betreiber-uebersicht.md) | angenommen |
| 0034 | [Erscheinungsbild je Betrieb](0034-erscheinungsbild.md) | angenommen |
| 0035 | [Sicherheitsunterweisung: Nachweis je Person, SCORM-Pakete im abgeschotteten Rahmen](0035-sicherheitsunterweisung.md) | angenommen |
| 0036 | [Unabhängige Instanzen: Staging und Produktion auf einem Server](0036-staging-auf-einem-server.md) | angenommen |
| 0037 | [Speicher des App-Servers mit LUKS verschlüsseln, Freigabe über Tang](0037-speicher-verschluesseln.md) | angenommen |
| 0038 | [Deployment vom Server aus statt über GitHub Actions](0038-deployment-vom-server-aus.md) | angenommen |
| 0039 | [Einfacher Server: ein Compose-Stack, ein Befehl](0039-einfacher-server.md) | teilweise ersetzt durch 0041 (in Erprobung, `infra/` bleibt bis dahin) |
| 0040 | [Ganze Platte verschlüsselt, Freigabe über eigenen Tang-Server](0040-ganze-platte-verschluesseln.md) | angenommen (für 0039, in Erprobung) |
| 0041 | [Eine Compose-Datei je Instanz, Caddy als eigener Stack](0041-instanz-je-compose-datei.md) | angenommen (ersetzt Teile von 0039, in Erprobung) |
