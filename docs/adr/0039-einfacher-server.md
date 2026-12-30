# 0039 Einfacher Server: ein Image, Bau und Backup auf dem Server

**Status:** angenommen (2026-12-29), umgesetzt in `server/` ([server.md](../server.md)), im Einsatz seit 2026-12-30. Ergänzt durch [0040](0040-ganze-platte-verschluesseln.md) (Verschlüsselung) und [0041](0041-instanz-je-compose-datei.md) (Instanzen, Caddy, Ablauf beim Ausliefern). Ersetzt 0018, 0036, 0037 und 0038 (entfernt, der alte Aufbau steht im Git-Verlauf).

**Kontext:** Der erste Aufbau brauchte zwei Server, vier Einrichtungsskripte, drei Compose-Stacks und rund 80 Handgriffe. Für einen Pilotbetrieb mit etwa 20 Personen und einen einzelnen Provider ist das zu viel: Was niemand sicher bedienen kann, ist auch nicht sicher.

**Entscheidung:**
- **Ein Befehl** für das, was `docker compose` allein nicht sicher kann: `malerhub` legt Instanzen an, liefert aus und stellt wieder her. Passwörter und Schlüssel erzeugt er selbst.
- **Ein Image** für App, Migrationen, Provider-Skripte und Demo-Daten. Demo-Daten lassen sich nur außerhalb der Produktion laden.
- **Der Server holt und baut den Stand selbst.** GitHub hat keinen Zugang zum Server: Ein SSH-Schlüssel mit Docker-Rechten in GitHub käme Root-Rechten für jeden gleich, der dort einen Workflow ändern kann. In die Produktion kommt nur `main` mit grüner CI. Weil das Ergebnis der CI damit zählt, sind Actions auf feste Commit-SHAs gesetzt, `main` soll geschützt sein, und KI-Agenten mergen nie.
- **Außerhalb der Produktion nur Demo-Daten**, eigene Secrets, Netze und Datenbank je Instanz.
- **Backup stündlich** mit restic, verschlüsselt, zu einem anderen Anbieter, dazu wöchentlich eine Probe-Wiederherstellung. Vor jedem neuen Stand der Produktion kommt ein Backup, ohne Backup kein neuer Stand.
- **Startvorbereitung als Superuser** `postgres` (Dienst `setup`): Rollen und Migrationen. `pg_dump` läuft ebenso, weil es wegen `FORCE RLS` sonst keine Zeilen sieht. Die App selbst verbindet sich nur als `app_login`, ohne Superuser und ohne `BYPASSRLS`. Am RLS-Prinzip ([0005](0005-rls-zusaetzlich.md)) ändert sich nichts.
- **Überwachung ohne eigenen Server:** Backup-Container und App melden sich bei einem Dienst für Cron-Überwachung ([operations.md](../operations.md#überwachung-und-alarm)). Der früher geplante Server mit Uptime Kuma und ntfy (0027) wurde nie eingerichtet und entfällt. Das Format passt weiter zu beiden.

**Bewusste Abstriche gegenüber dem ersten Aufbau (vom Provider am 2026-12-29 bestätigt):**

| Vorher | Jetzt | Ausgleich |
|---|---|---|
| Datenverlust höchstens 5 Minuten (fortlaufendes WAL-Archiv mit pgBackRest) | höchstens rund 1 Stunde, WAL-Archiv vielleicht später | Backup direkt vor jedem neuen Stand |
| Zwei Backup-Speicher, einer unveränderlich | einer | anderer Anbieter; Versionierung im Bucket, alte Versionen einige Tage behalten, Zugang ohne Recht zum Löschen von Versionen |

**Verworfen:**
- *Miet-Plattform (PaaS):* noch weniger Handgriffe, aber monatlich teurer, und bei gemieteter Datenbank wäre eine Änderung an RLS nötig (`FORCE ROW LEVEL SECURITY`).
- *Coolify oder Dokploy:* bringen eine eigene Plattform mit, die selbst gepflegt und abgesichert werden muss. Rollen, Migrationen und Zurückrollen müssten trotzdem selbst gebaut werden.
- *Deployment aus GitHub Actions per SSH:* siehe oben.

**Folgen:**
- Fotos sind nicht im Backup ([backup.md](../backup.md#was-nicht-im-backup-ist)).
- Migrationen laufen nur vorwärts. Startet nach einer Migration wieder der alte Stand, muss er mit dem neuen Schema umgehen können: Spalten erst einen Stand später umbenennen oder löschen.
- Staging und Produktion auf einem Server teilen sich den Kernel und die Leistung. Ein Ausfall des Servers trifft beide.
- Einen Alarm gibt es nur, wenn eine Adresse dafür eingetragen ist (`BACKUP_PING_URL`).
- Vor den ersten echten Fotos: Führerscheinfotos in der App verschlüsseln (Issue #125).
