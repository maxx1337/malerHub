# Backups und Wiederherstellung

> Ein Backup, das nie zurückgespielt wurde, zählt nicht. Deshalb läuft monatlich ein automatischer Restore-Test.

## Überblick

| Ebene | Werkzeug | Ziel | Häufigkeit | Aufbewahrung |
|---|---|---|---|---|
| WAL-Archiv (PITR) | pgBackRest `archive-push` | Bucket 1 | laufend, spätestens alle 5 min (`archive_timeout`) | wie Full-Backups |
| Basis-Backups | pgBackRest `backup` | Bucket 1 | Full So 01:30, Diff Mo–Sa 01:30 | `BACKUP_RETENTION_DAYS` (28 Tage PITR-Fenster; das Full-Backup davor bleibt, also bis ~35 Tage) |
| Logischer Dump | `pg_dump` + age | Bucket 2 (anderer Standort) | täglich 02:30 | `DUMP_RETENTION_DAYS` (30 Tage) |
| Server-Snapshot (nur falls im Tarif fest enthalten) | Backup-Funktion des Hosters | beim Hoster | je nach Tarif (täglich oder wöchentlich) | je nach Tarif |
| Restore-Test | `mh-restore-test` | Bericht lokal + Bucket 2 `reports/` | monatlich am 1., 04:00 | Berichte unbegrenzt (keine Personendaten) |

**Ziele:** Datenverlust (RPO) ≤ 5 min; Wiederherstellung (RTO) < 2 h bei der aktuellen Datenmenge.

**Verschlüsselung:** pgBackRest verschlüsselt client-seitig (AES-256, `BACKUP_CIPHER_PASS`). Dumps werden mit [age](https://age-encryption.org) an einen öffentlichen Schlüssel verschlüsselt. Ohne diese Schlüssel sind die Backups wertlos – sie liegen zusätzlich offline (siehe [operations.md](operations.md)).

**Server-Snapshots** sind nicht crash-konsistent für Postgres garantiert und nur für die Server-Konfiguration gedacht. Sie ersetzen die beiden Buckets nicht (gleiches Konto, zu selten, kein Restore-Test). Die Datenbank wird immer aus pgBackRest oder dem Dump wiederhergestellt. Daten und Secrets sind darin mit LUKS verschlüsselt ([ADR 0037](adr/0037-speicher-verschluesseln.md)); ein zurückgespielter Server braucht dieselbe IP-Adresse oder das Notfall-Passwort. Personendaten bleiben es trotzdem: Ihre Aufbewahrung darf die Löschfrist unten nicht überschreiten.

## Buckets (S3-kompatibler Object Storage)

- Bucket 1 `…-pgbackrest`, Bucket 2 `…-dumps` an einem anderen Standort. Beide in Deutschland und möglichst bei einem anderen Anbieter als der Server: Dann überstehen die Backups auch ein gesperrtes oder gekapertes Hoster-Konto. Der Anbieter muss Object Lock (Compliance) und Lifecycle-Regeln können.
- Beide privat, eigene Zugangsschlüssel. Keine Versionierung auf Bucket 1 (pgBackRest verwaltet die Aufbewahrung selbst).
- Bucket 2 **unveränderlich** (Schutz gegen Ransomware und gestohlene Zugangsschlüssel): beim Anlegen Object Lock aktivieren (geht nachträglich nicht), Standard-Aufbewahrung **Compliance, 30 Tage** (kann niemand verkürzen, auch der Betreiber nicht; Governance ließe sich mit dem Zugangsschlüssel umgehen). Lifecycle-Regeln: `dumps/` nach 31 Tagen ablaufen lassen (Expiration) **und** alte Versionen nach 1 Tag endgültig löschen (`NoncurrentDays: 1`) – sonst lebt ein gelöschter Dump als alte Version weiter. Das Skript löscht zusätzlich selbst (`rclone delete` setzt bei Versionierung nur eine Löschmarke). Aufbewahrung nie länger als die Löschfrist (unten).
- **Fotos-Bucket:** **ohne** Object Lock und **ohne** Versionierung – Führerscheinfotos müssen nach der Prüfung sofort und endgültig weg; unveränderlicher Speicher widerspricht dieser Löschpflicht. Lifecycle-Regel als Sicherheitsnetz: alles unter `license-check/` nach 30 Tagen löschen (normal löscht die App Fotos schon bei Bestätigung/Ablehnung; ein 30 Tage ungeprüftes Foto ist danach nicht mehr abrufbar → Kontrolle ablehnen, Fahrer fotografiert neu). Fotos sind bewusst **nicht** Teil der Backups und liegen nicht in der Datenbank (sie würden sonst ~35 Tage in Backups weiterleben).
- **Lernpakete** der Unterweisungen (`<betrieb>/training/`) liegen im selben Speicher und sind ebenfalls nicht im Backup. Nach Verlust lädt das Büro das Paket neu hoch und veröffentlicht. Nachweise und Unterschriften stehen in der Datenbank und sind gesichert.

## Aufbewahrung und Löschfristen (DSGVO)

- Gelöschte Daten verschwinden aus den Backups nach höchstens **ca. 35 Tagen**: pgBackRest behält bei `retention-full-type=time` das letzte Full-Backup, das älter als 28 Tage ist (wöchentliches Full → bis 35 Tage), und räumt erst nach dem nächsten erfolgreichen Backup auf – fallen Backups aus, entsprechend später. Dumps: 30 Tage (Object Lock) + Lifecycle-Regel (31 Tage, alte Versionen +1 Tag). Diese Frist gehört ins Verzeichnis der Verarbeitungstätigkeiten.
- Nach jeder Wiederherstellung müssen Löschungen nach dem Backup-Zeitpunkt erneut ausgeführt werden: Lösch-Jobs der Module sind idempotent und laufen nach einem Restore einmal komplett (Modul-Pflicht, siehe Skill `neues-modul`).
- Restore-Berichte enthalten nur Tabellennamen und Zeilenzahlen.

## Restore-Test (automatisch)

`infra/scripts/backup-job.sh restore-test` (Timer: monatlich). Im Einmal-Container `restore-test`, ohne Verbindung zum Produktions-Datenbanknetz:

1. Neuestes Backup darf höchstens 8 Tage alt sein.
2. `pgbackrest restore` (neuestes Backup + alle WAL bis zum Ende) in ein leeres Verzeichnis, temporäres Postgres nur am Unix-Socket, Archivierung aus.
3. Prüfungen: Recovery abgeschlossen, Stand der Daten (`restored_until`), Migrationen vorhanden, Rollen vorhanden, alle Tabellen mit `FORCE RLS`, `pg_amcheck` (Heap + Indizes).
4. Neuester `pg_dump` (≤ 48 h) wird entschlüsselt und in eine leere Datenbank eingespielt; Tabellen müssen mit dem PITR-Restore übereinstimmen.
5. Bericht: `/var/lib/malerhub/restore-reports/latest.md|json` und Bucket 2 `reports/`. Exit-Code ≠ 0 → Alarm (`malerhub-alert@`).

`deploy.sh` verweigert ein Deployment ohne erfolgreichen Restore-Test der letzten 31 Tage.

## Wiederherstellung im Notfall

Vorher: Ursache verstehen, Schreibzugriffe stoppen (`docker compose stop web`), Entscheidung dokumentieren.

### A) Point-in-Time-Recovery (Standard)

Getestet im Smoke-Test (Schritt „Notfall-PITR“).

```bash
cd /opt/malerhub/infra
docker compose stop web
# Vorher ggf. Server-Snapshot beim Hoster als Rückfallebene anlegen.
docker compose exec postgres mh-backup info   # nur für "name": Label des letzten Backups VOR dem Restore-Punkt
docker compose stop postgres
docker compose run --rm --no-deps postgres mh-restore name deploy-<commit> <backup-label>   # Restore-Punkt eines Deployments
#   … mh-restore time "2026-12-24 10:00:00+01"     # Zeitpunkt (Backup wählt pgBackRest)
#   … mh-restore latest                             # bis zum Ende des Archivs
docker compose up -d --wait postgres
docker compose exec postgres mh-backup check   # Archivierung läuft auf dem neuen Timeline-Zweig
docker compose exec postgres mh-backup full    # frisches Full-Backup nach dem Restore
docker compose up -d --wait
```

`mh-restore` nutzt `pgbackrest restore --delta`: nur abweichende Dateien im Datenverzeichnis werden ersetzt. Danach Lösch-Jobs nachziehen (siehe oben).

### B) Aus dem pg_dump (Bucket 1 verloren oder beschädigt)

```bash
# Auf einem Rechner mit der age-Identität (Datei aus Bucket 2 laden, z. B. per Web-Konsole des Anbieters oder rclone):
age -d -i dump-age-identity.txt <datei>.tar.age | tar -xf -     # globals.sql, db.dump
# Neuer, leerer Stack (Rollen legt mh-db-roles an), dann:
docker compose cp db.dump postgres:/tmp/db.dump
docker compose exec postgres pg_restore -U postgres -d malerhub --exit-on-error /tmp/db.dump
docker compose exec postgres mh-backup init && docker compose exec postgres mh-backup full
```

### C) Server komplett verloren

Neuen Server nach [operations.md](operations.md) einrichten, auf dem Monitoring-Server zuerst die neue Adresse freigeben (`setup-tang.sh`), Speicher wieder verschlüsseln (gleiche `.env` aus dem Passwort-Manager), Stack ohne `web` starten, dann A) mit `mh-restore latest` (bis zum Ende des Archivs), anschließend `deploy.sh`.
