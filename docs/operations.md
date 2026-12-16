# Betrieb (Produktion)

Ein Server bei Hetzner (Standort Deutschland), Docker Compose, Caddy. Alles liegt in `infra/`.
Backups und Wiederherstellung: [backup.md](backup.md). Entscheidungen: [ADR 0008](adr/0008-hetzner-selfhosting.md), [ADR 0018](adr/0018-backups-pgbackrest.md).

```
Internet ─443/80─> caddy ──edge──> web (Next.js) ──db (intern)──> postgres ──egress──> Object Storage (WAL, Backups)
                                                                   backup/restore-test (Einmal-Jobs) ──> Object Storage
```

| Dienst | Image | Zweck |
|---|---|---|
| `caddy` | `caddy:2` | HTTPS (Let's Encrypt), HSTS, HTTP→HTTPS, keine Zugriffslogs |
| `web` | `infra/web/Dockerfile` | App (Next.js `standalone`, ohne Entwicklungs-Pakete), läuft als `node`, Dateisystem schreibgeschützt |
| `postgres` | `infra/postgres/Dockerfile` | Postgres 17 + pgBackRest, keine veröffentlichten Ports |
| `migrate` | `infra/web/Dockerfile` (Ziel `migrate`) | Einmal-Job: Migrationen und Betreiber-Skripte als `app_owner` (mit esbuild gebündelt, nur Node.js) |
| `backup` / `restore-test` | wie `postgres` | Einmal-Jobs: `pg_dump`, Restore-Test |

## Datenbank-Rollen

Angelegt von `infra/postgres/bin/mh-db-roles` (beim ersten Start und bei jedem Deployment, idempotent):

| Rolle | Rechte | Verwendet von |
|---|---|---|
| `postgres` | Superuser | nur Notfall/pgBackRest (lokaler Socket im Container) |
| `app_owner` | `LOGIN`, `BYPASSRLS`, besitzt die Datenbank, kein Superuser | Migrationen, `pg_dump` |
| `app_user` | `NOLOGIN`, Träger aller Policies | – |
| `auth_service`, `import_service`, `job_service`, `job_queue`, `operator_service` | `NOLOGIN`, Anmeldeschicht ([ADR 0014](adr/0014-anmeldung.md)), Import-API ([ADR 0016](adr/0016-import-api.md)), Hintergrund-Jobs und pg-boss ([ADR 0019](adr/0019-hintergrund-jobs.md)) bzw. Betreiber-Oberfläche ([ADR 0021](adr/0021-betreiber-oberflaeche.md)); vorab angelegt, weil `app_owner` kein `CREATEROLE` hat (Liste `APP_ROLES` im Skript) | – |
| `app_login` | `LOGIN`, Mitglied aller `APP_ROLES` **ohne INHERIT** (Rechte nur nach `SET ROLE` durch `withTenant`/`withAuthService`), `statement_timeout` 30 s | App (`DATABASE_URL`) |

Der Smoke-Test prüft: `app_login` hat ohne `SET ROLE` keine Rechte, als `app_user` ohne Mandanten-Kontext keine Zeilen und darf keine Mandanten anlegen; Einladung (über `auth_service`) und Import-API (über `import_service`) funktionieren; `app_owner` sieht alles.

## Server einrichten (einmalig)

1. **Server:** Hetzner Cloud, Standort `fsn1` oder `nbg1`, Ubuntu LTS. Empfehlung: ≥ 4 vCPU / 8 GB RAM, weil die Images auf dem Server gebaut werden. Hetzner-**Backups** (tägliche Server-Snapshots) aktivieren – kostenpflichtig, vorher freigeben lassen.
2. **Cloud-Firewall** (Hetzner, nicht `ufw`: Docker umgeht `ufw`): eingehend nur TCP 22 (nur feste Admin-IPs), TCP 80, TCP 443, UDP 443. Postgres hat keinen veröffentlichten Port.
3. **SSH:** nur Schlüssel (`PasswordAuthentication no`, `PermitRootLogin no`), `unattended-upgrades` aktiv, Zeitzone `Europe/Berlin`.
4. **Pakete:** Docker Engine + Compose-Plugin (offizielles Docker-Repo), `git`, `jq`, `curl`, `age`.
5. **Benutzer** `malerhub` (Mitglied der Gruppe `docker`), Repo nach `/opt/malerhub` klonen (Deploy-Key, nur lesend).
6. **Object Storage:** zwei Buckets anlegen (privat): `…-pgbackrest` am Server-Standort, `…-dumps` am **anderen** deutschen Standort (beim Anlegen Object Lock aktivieren). Je Bucket eigene Zugangsschlüssel. Details: [backup.md](backup.md).
7. **Secrets:** `cp infra/.env.example infra/.env && chmod 600 infra/.env`, ausfüllen (Passwörter mit `openssl rand -base64 36 | tr -d '/+=' | cut -c1-40`).
   `age-keygen -o /etc/malerhub/dump-age-identity.txt`, dann `chown root:999 … && chmod 640 …` (999 = `postgres` im Container); öffentlichen Schlüssel (`age1…`) als `DUMP_AGE_RECIPIENT` eintragen.
   Optionale App-Funktionen (Microsoft-Anmeldung, Web Push): `cp infra/app.env.example infra/app.env && chmod 600 infra/app.env`, nur benötigte Zeilen setzen (`DATA_ENCRYPTION_KEY`, `VAPID_*`).
   Fotos (Führerscheinkontrolle nur bis zur Prüfung, Meldungen bis 90 Tage nach dem Erledigen) liegen im Volume `fotos` (nicht im Backup). Alternativ Hetzner Object Storage: `STORAGE_DRIVER=s3` und `S3_*` in `app.env` (eigener privater Bucket ohne Versionierung und Object Lock, siehe [backup.md](backup.md)). Hintergrund-Jobs laufen in der App (`JOBS_ENABLED`, Standard an); E-Mails: ohne Konfiguration nur Log; für echten Versand `MAIL_TRANSPORT=smtp`, `SMTP_*` und `MAIL_FROM` in `app.env` (Port 587 mit STARTTLS: Hetzner Cloud sperrt ausgehend 25 und 465). Prüfen: `docker compose logs web | grep -i "E-Mail"` nach dem nächsten Job-Lauf. Job-Pings (`JOB_PING_URLS`) und Alarm (`ALERT_WEBHOOK_URL`): siehe „Überwachung und Alarm“.
   **Offline ablegen** (Passwort-Manager, getrennt vom Server): `BACKUP_CIPHER_PASS`, die age-Identität, Bucket-Zugangsdaten, `DATA_ENCRYPTION_KEY`. Ohne die ersten drei ist kein Restore möglich; ohne `DATA_ENCRYPTION_KEY` müssen Entra-Secrets neu eingetragen werden.
8. **DNS:** A/AAAA-Record der Domain auf den Server, bevor Caddy startet (Zertifikat).
9. **Erstes Deployment:** `ALLOW_WITHOUT_RESTORE_TEST=1 infra/scripts/deploy.sh`
10. **Erster Betrieb und Admin:** Mandant per SQL als `app_owner` anlegen, dann `infra/scripts/tool.sh invite --tenant <slug> --new-admin "Name"`; den ausgegebenen Link der Person geben. Weitere Betreiber-Skripte: `tool.sh import-key` (Schlüssel für den Sync-Dienst), `tool.sh module` (Modul ein-/ausschalten), `ENTRA_CLIENT_SECRET=… tool.sh entra` (Microsoft-Anmeldung; Secret nur in der Shell, nie in einer Datei).
11. **Backups starten:** `docker compose -f infra/compose.yaml exec postgres mh-backup init`, dann `infra/scripts/backup-job.sh full`, `… dump`, `… restore-test`.
12. **Timer:** `sudo cp infra/systemd/* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now malerhub-backup-full.timer malerhub-backup-diff.timer malerhub-dump.timer malerhub-restore-test.timer`
13. **Betreiber-Oberfläche (optional, [ADR 0021](adr/0021-betreiber-oberflaeche.md)):** DNS-Eintrag für eine eigene Subdomain (z. B. `betreiber.example.de`) auf den Server, `MALERHUB_OPERATOR_DOMAIN` in `infra/.env` setzen, deployen. Konto anlegen: `infra/scripts/tool.sh operator --new "Name"`, Link auf dem eigenen Gerät öffnen und Passkey einrichten. Danach gehen Betrieb anlegen, Module, Import-Schlüssel, Entra und erster Admin auch im Browser. Sperren: `tool.sh operator --disable <id>`. Optional den Host in Caddy zusätzlich auf feste IP-Adressen beschränken.

14. **Eigene Adresse eines Betriebs (optional, [ADR 0022](adr/0022-eigene-domains.md)):** In der Betreiber-Oberfläche beim Betrieb eintragen. Der Betrieb legt `CNAME` (auf den App-Host) und den angezeigten `TXT`-Eintrag an, danach „DNS prüfen“. Das Zertifikat holt Caddy beim ersten Aufruf (on-demand TLS). Passkeys gelten pro Domain: alle Personen des Betriebs brauchen danach einen neuen Einladungslink; bei Microsoft-Anmeldung die angezeigte Umleitungs-URI in der App-Registrierung ergänzen.

## Deployment

```bash
infra/scripts/deploy.sh            # origin/main
infra/scripts/deploy.sh <commit>   # bestimmter Stand
```

Das Skript bricht ab, wenn der letzte Restore-Test älter als 31 Tage oder fehlgeschlagen ist. Danach: Code holen → Images bauen (`:latest`, alte werden danach entfernt) → Restore-Punkt `deploy-<commit>` → Rollen (`mh-db-roles`) → Migrationen → Dienste neu starten (`--wait`) → Health-Check über HTTPS. Vorher Skill `release-check`.

**Rollback:** `infra/scripts/deploy.sh <vorheriger-commit>`. Migrationen laufen nur vorwärts; hat eine Migration Daten beschädigt: Point-in-Time-Recovery auf den Restore-Punkt `deploy-<commit>` ([backup.md](backup.md)).

## Updates

- **Basis-Images** (Postgres-Minor, Caddy, Node): `deploy.sh` baut mit `--pull`. Renovate/CI-Job „Infra“ prüft wöchentlich.
- **Postgres-Major-Upgrade:** nicht automatisch. Über `pg_dump`/Restore oder `pg_upgrade` in einem eigenen, geplanten Schritt; danach neues Full-Backup und `mh-backup init` (neue Stanza-Version).
- **Server:** `unattended-upgrades`; Neustarts außerhalb der Backup-Zeiten (01:30–05:00).

## Logs und Überwachung

- Container-Logs: `docker compose logs`, rotiert (5 × 10 MB je Dienst). Caddy schreibt keine Zugriffslogs (IP-Adressen sind personenbezogen); Postgres loggt ohne `DETAIL` (`log_error_verbosity=terse`), damit keine Werte wie E-Mail-Adressen im Log landen.
- Fehlgeschlagene Backup-Jobs: `malerhub-alert@.service` schreibt ins Journal und ruft optional `ALERT_WEBHOOK_URL` auf (z. B. eigenes Uptime Kuma/ntfy; ein externer Dienst nur mit AV-Vertrag und ohne Personendaten).
- Hintergrund-Jobs (pg-boss) und Erreichbarkeit: siehe „Überwachung und Alarm“. Zusätzlich empfohlen: Warnung bei Plattenplatz < 20 %.

## Überwachung und Alarm

Drei Signale, alle ohne Personendaten, ohne Mandantennamen und ohne Fehlertexte:

| Signal | Quelle | Alarm, wenn |
|---|---|---|
| Erreichbarkeit | Uptime Kuma prüft `https://<domain>/api/health` | keine Antwort oder nicht `200` |
| Job lebt | jeder pg-boss-Job ruft nach Erfolg seine Push-URL auf (`JOB_PING_URLS`) | Ping bleibt länger als das Intervall aus |
| Job gescheitert | App schickt nach dem letzten Versuch (auch bei Zeitüberschreitung) oder bei Teilfehlern eine Meldung an `ALERT_WEBHOOK_URL` | sofort |

`/api/health` prüft App und Datenbank (`SELECT 1` über die App-Rolle) und antwortet `200 {"status":"ok","db":"ok"}` bzw. `503` ohne Details. Caddy und `deploy.sh` nutzen denselben Endpunkt. Eine Prüfung über eine eigene Betriebs-Domain ist nicht nötig, es ist dieselbe App.

**Warum eine URL je Job:** Uptime Kuma vergibt für jeden Push-Monitor ein eigenes zufälliges Token, eine Basis-URL mit angehängtem Jobnamen passt dazu nicht (und ein erratbarer Name statt Token ließe Fremde „alles in Ordnung“ melden). Healthchecks funktioniert genauso (eine Ping-URL je Check). Deshalb `JOB_PING_URLS` mit `queue-name=URL`-Paaren in `infra/app.env`; nicht genannte Jobs pingen nicht, unbekannte Namen meldet die App beim Start als Warnung. Ohne Wert passiert nichts.

**Verhalten der App:**
- Ping: `GET` auf die URL nach jedem erfolgreichen Lauf (auch wenn nichts zu tun war), Timeout 10 s. Fehler beim Ping oder Alarm lassen den Job nicht scheitern; im Log steht nur Job-Name und Fehlerart, nie die URL (enthält das Token).
- Fehlschlag: Jeder gescheiterte Versuch steht im Log (`Jobs: <job> fehlgeschlagen (Versuch n von 4, <Fehlerart>)`). pg-boss wiederholt dreimal (Abstand 1 bzw. 5 min); erst wenn der vierte Versuch scheitert, geht per `POST` (Klartext, wie `infra/scripts/alert.sh`) an `ALERT_WEBHOOK_URL`: `MalerHub: Job <job> fehlgeschlagen (<Zeitpunkt UTC>). Details: docker compose logs web`. Versuch und Limit liest die App aus dem Job (pg-boss), nicht aus einer eigenen Konstante.
- Zeitüberschreitung: Läuft ein Lauf länger als die Ablaufzeit der Queue (pg-boss-Standard 15 min), verbucht pg-boss den Versuch als gescheitert und wiederholt ihn, auch wenn der Lauf danach noch normal endet. Dann gibt es keinen Ping, im Log steht `Jobs: <job> abgebrochen (Versuch n von 4, Zeitüberschreitung)`, und nach dem letzten Versuch kommt der Alarm `MalerHub: Job <job> fehlgeschlagen, Zeitüberschreitung (…)`. Dasselbe kann beim Herunterfahren der App passieren (laufender Job wird abgebrochen).
- Teilfehler: Jobs, die Betriebe einzeln abarbeiten, lassen einen Fehler in einem Betrieb die anderen nicht aufhalten. `license-check-tick` und `reports-tick` scheitern danach trotzdem als Ganzes (Wiederholung, Alarm wie oben). `winworker-apply` endet normal (übernommene Betriebe bleiben übernommen, der nächste Lauf versucht die übrigen erneut): Er pingt, und zusätzlich geht bei jedem solchen Lauf `MalerHub: Job winworker-apply für <n> Betrieb(e) fehlgeschlagen (…)` an `ALERT_WEBHOOK_URL`. Nur die Anzahl, keine Betriebsnamen, IDs oder Fehlertexte; welche Fehlerart es war, steht im Log (`Jobs: WinWorker-Übernahme – …`).
- `ALERT_WEBHOOK_URL` steht in `infra/.env` und gilt für Backup- und Job-Alarme; Compose reicht sie an `web` weiter. Die App prüft beim Start, ob der Wert eine gültige URL ist (ein ungültiger Wert verhindert den Start, ebenso ein ungültiges `JOB_PING_URLS`). `http://` bleibt für `ALERT_WEBHOOK_URL` erlaubt, weil `alert.sh` es schon immer akzeptiert; über das Internet trotzdem nur `https://` verwenden (die URL kann ein Token enthalten).

### Einrichtung

Voraussetzung: eigener kleiner Server, **nicht** der App-Server (fällt der aus, muss der Alarm trotzdem kommen). Neuer Server = Kosten, vorher freigeben lassen.

1. Kleinster Hetzner-Cloud-Server (Standort Deutschland), Docker, Firewall nur 22 (Admin-IPs) und 443. Uptime Kuma (Image `louislam/uptime-kuma`) und ntfy (Image `binwiederhier/ntfy`, Topics mit Zugriffsschutz) hinter Caddy mit HTTPS, eigener Subdomain, Anmeldung mit starkem Passwort und 2FA.
2. **Benachrichtigung** in Uptime Kuma einrichten: ntfy (App auf dem Handy des Betreibers) oder SMTP. Keine Dienste außerhalb der EU ohne AV-Vertrag; Texte enthalten ohnehin nur Job-Namen.
3. **HTTP-Monitor** „MalerHub App“: `https://<domain>/api/health`, alle 60 s, Schlüsselwort `"status":"ok"`, Alarm nach 3 Fehlversuchen. Zertifikatsablauf-Warnung einschalten.
4. **Push-Monitore** je Job, Intervall = Takt + Puffer:

   | Job (`queue-name`) | Takt | Intervall im Monitor |
   |---|---|---|
   | `license-check-tick` | alle 30 min | 40 min |
   | `winworker-apply` | alle 15 min (plus nach jedem Import) | 20 min |
   | `reports-tick` | alle 15 min (plus nach jeder Meldung) | 20 min |
   | `cleanup-daily` | täglich 03:15 | 25 h |

   Push-URLs der Monitore (`https://kuma.example.de/api/push/<token>?status=up&msg=OK`) in `infra/app.env` eintragen:
   `JOB_PING_URLS=license-check-tick=https://…,winworker-apply=https://…,reports-tick=https://…,cleanup-daily=https://…`
5. **Alarm-Webhook:** ntfy-Topic (z. B. `https://ntfy.example.de/malerhub-alarm`, mit Zugriffstoken in der URL oder Topic nur für den Betreiber) als `ALERT_WEBHOOK_URL` in `infra/.env`. Gilt dann auch für Backup-Fehler.
6. Deployen (`infra/scripts/deploy.sh`). Prüfen: Nach dem nächsten Lauf werden die Push-Monitore grün; `docker compose logs web | grep "Jobs:"` zeigt keine Warnung zu `JOB_PING_URLS`. Test-Alarm: `curl -fsS -H 'Content-Type: text/plain' --data 'MalerHub: Test' "$ALERT_WEBHOOK_URL"`.

Ein Token gehört nicht in Tickets oder Chats; bei Verdacht im Monitor neu erzeugen und `app.env` anpassen.

### Reaktion auf Alarme

| Alarm | Erste Schritte |
|---|---|
| `/api/health` down | `docker compose -f infra/compose.yaml ps`; `logs web` und `logs postgres`. `503` = Datenbank nicht erreichbar (Postgres läuft? Platte voll?). Keine Antwort = Caddy/Server/DNS. Nach einem Deployment: Rollback mit `deploy.sh <vorheriger-commit>`. |
| Push-Monitor eines Jobs ausgeblieben | Läuft die App (`/api/health`)? `docker compose logs web \| grep "Jobs:"`: steht dort „Start fehlgeschlagen“, laufen gar keine Jobs (Datenbank-Rollen `job_service`/`job_queue`, `JOBS_ENABLED`). Fehlen nur Pings: Netz vom App-Server zum Monitor-Server (Log `Ping für … fehlgeschlagen`). Alle Jobs gleichzeitig = meist App oder Monitor-Server, ein einzelner = dieser Job. |
| `Job <job> fehlgeschlagen, Zeitüberschreitung` | Lauf dauert länger als die Ablaufzeit: Datenbank langsam oder gesperrt (`pg_stat_activity`), Object Storage oder SMTP hängt, ungewöhnlich große Datenmenge (z. B. erster WinWorker-Stand). Ursache beheben; dauert ein Lauf regulär länger, `expireInSeconds` der Queue erhöhen (Code-Änderung). |
| `Job winworker-apply für <n> Betrieb(e) fehlgeschlagen` | `docker compose logs web \| grep "WinWorker-Übernahme"` zeigt die Fehlerarten. Welche Betriebe betroffen sind, steht bewusst weder im Alarm noch im Log; ob der neueste Stand übernommen wurde, zeigt die Seite „WinWorker-Importe“ im jeweiligen Betrieb. Kommt alle 15 min erneut, bis die Ursache behoben ist. |
| `Job <job> fehlgeschlagen` | `docker compose logs web \| grep "<job>"` zeigt die Fehlerart je Versuch. Jobs sind idempotent: Ist die Ursache behoben (z. B. Datenbank wieder da), holt der nächste geplante Lauf alles nach. Häufige Ursachen: Datenbank/Platte, Object Storage (`S3_*`), SMTP. Bleibt es, Inhalt nur mit Betreiber-Rechten in `pgboss.job` (Spalte `output`) ansehen, nichts davon in Tickets kopieren. |
| Backup-Alarm | siehe [backup.md](backup.md). |

Der Ping von `winworker-apply` zeigt nur, dass der Job läuft, nicht dass der Sync-Dienst im Büro Daten schickt. Ob neue Stände ankommen, zeigt die Seite „WinWorker-Importe“.

## Lokal testen

`infra/test/smoke.sh` baut alle Images und startet den Stack mit einer S3-Attrappe (versitygw, eigene TLS-CA). Geprüft werden Rollen/RLS, Betreiber-Skripte, Einladung, Import-API, HTTPS/HSTS/CSP, WAL-Archiv, Full-Backup, `pg_dump`, Restore-Test mit PITR und dass der Restore-Test einen fehlenden Dump als Fehler meldet. Läuft in CI (Workflow „Infra“); dort liegen die Build-Schichten im GitHub-Actions-Cache (`infra/test/compose.ci.yaml`).

## Offen / später

- Migrations-Job: brach lokal 2-mal in den ersten ~15 Smoke-Läufen mit einem Verbindungsfehler von postgres.js ab, danach in 37 Läufen nicht mehr (Ursache nicht belegt). `deploy.sh` versucht es einmal neu (Migrationen sind transaktional); der Smoke-Test nicht und protokolliert Verbindungen (`log_connections`), damit ein erneuter Fall in CI auswertbar ist.
- Images in CI bauen und signiert in eine Registry schieben statt auf dem Server zu bauen.
- Rate Limiting liegt in der App (Strang 2/6); Caddy setzt `X-Forwarded-For` auf die echte Client-IP.
- HSTS `preload` erst, wenn alle Subdomains dauerhaft HTTPS haben (schwer rückgängig zu machen).
