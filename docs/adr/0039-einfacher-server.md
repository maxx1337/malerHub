# 0039 Einfacher Server: ein Compose-Stack, ein Befehl

**Status:** angenommen (2026-12-29). Den gemeinsamen Stack und den Ablauf mit `update` und `release` ersetzt [0041](0041-instanz-je-compose-datei.md), der Rest gilt weiter. Umgesetzt in `server/` ([server.md](../server.md)). Auf einem echten Server noch nicht erprobt. Bis dahin bleibt `infra/` unverändert daneben stehen. Nach der Erprobung ersetzt diese Entscheidung [0018](0018-backups-pgbackrest.md), [0036](0036-staging-auf-einem-server.md), [0037](0037-speicher-verschluesseln.md) und den Ablauf in [0038](0038-deployment-vom-server-aus.md), 0027 wird dann neu geprüft.

**Kontext:** Der bisherige Weg braucht zwei Server, vier Einrichtungsskripte, drei Compose-Stacks und rund 80 Handgriffe. Für einen Pilotbetrieb mit etwa 20 Personen und einen einzelnen Provider ist das zu viel: Was niemand sicher bedienen kann, ist auch nicht sicher.

**Entscheidung:**
- **Ein Stack:** `server/compose.yaml` enthält Produktion, Staging, Caddy und Backup. Staging und Produktion haben getrennte Netze, Datenbanken, Volumes und Passwörter, Staging hat Grenzen für Speicher und CPU.
- **Ein Befehl:** `malerhub` richtet ein, aktualisiert, sichert und stellt wieder her. Passwörter und Schlüssel erzeugt er selbst.
- **Ein Image** für App, Migrationen, Provider-Skripte und Demo-Daten. Demo-Daten lädt es nur in Staging: Bei `NODE_ENV=production` bricht das Skript ab, und der Dienst kennt nur die Staging-Datenbank.
- **Der Server baut selbst**, wie in 0038. Keine Image-Ablage: Dort könnte jeder mit Schreibrecht im Repo über einen eigenen Workflow ein ungeprüftes Image ablegen.
- **Erst Staging, dann Produktion:** `update` nimmt `main` nur mit grüner CI, andere Stände nur auf Wunsch und nur für Staging. `release` übernimmt genau das Image, das auf Staging läuft, und nur, wenn es zu `main` gehört und die CI dafür grün ist. Auch Compose-Datei, Caddyfile und Backup-Skript der Produktion wechseln erst dann. Vorher kommt ein Backup. Startet der neue Stand nicht, läuft wieder der alte.
- **Backup stündlich** mit restic, verschlüsselt, zu einem anderen Anbieter, dazu wöchentlich eine Probe-Wiederherstellung.
- **Startvorbereitung als Superuser** `postgres` (Dienst `setup`), statt der Rolle `app_owner`. Die App selbst verbindet sich weiter nur als `app_login`, ohne Superuser und ohne `BYPASSRLS`. Am RLS-Prinzip ([0005](0005-rls-zusaetzlich.md)) ändert sich nichts.
- **Ganze Platte verschlüsselt** mit LUKS, Freigabe über einen eigenen Tang-Server: [0040](0040-ganze-platte-verschluesseln.md).

**Bewusste Abstriche (vom Provider am 2026-12-29 bestätigt):**

| Bisher | Jetzt | Ausgleich |
|---|---|---|
| Datenverlust höchstens 5 Minuten (WAL-Archiv) | höchstens rund 1 Stunde (vom Provider noch einmal bestätigt, WAL-Archiv vielleicht später) | Backup direkt vor jeder Freigabe |
| Staging und Produktion mit eigener Compose-Datei | gemeinsame Datei | getrennte Netze, Daten und Passwörter, im Test geprüft |
| Zwei Backup-Speicher, einer unveränderlich | einer | anderer Anbieter; Versionierung im Bucket, alte Versionen einige Tage behalten, Zugang ohne Recht zum Löschen von Versionen |

**Verworfen:**
- *Miet-Plattform (PaaS):* noch weniger Handgriffe, aber monatlich teurer, und bei gemieteter Datenbank wäre eine Änderung an RLS nötig (`FORCE ROW LEVEL SECURITY`).
- *Coolify oder Dokploy:* bringen eine eigene Plattform mit, die selbst gepflegt und abgesichert werden muss. Rollen, Migrationen und Zurückrollen müssten trotzdem selbst gebaut werden.

**Folgen:**
- Fotos sind weiter nicht im Backup, wie bisher ([backup.md](../backup.md)).
- Migrationen laufen nur vorwärts. Startet nach einer Migration wieder der alte Stand, muss er mit dem neuen Schema umgehen können: Spalten erst eine Freigabe später umbenennen oder löschen.
- Einen Alarm gibt es nur, wenn eine Adresse dafür eingetragen ist (`BACKUP_PING_URL`).
- Vor den ersten echten Daten: Führerscheinfotos in der App verschlüsseln (Issue #125) und die Aussagen in `security.md`, `privacy.md` und `backup.md` anpassen.
