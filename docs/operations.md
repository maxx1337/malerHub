# Betrieb (Produktion)

Ein Server in Deutschland (Hoster austauschbar), Docker Compose, Caddy, dazu optional [weitere Instanzen](#weitere-instanzen-staging-demo) wie Staging. Alles liegt in `infra/`.
Backups und Wiederherstellung: [backup.md](backup.md). Entscheidungen: [ADR 0008](adr/0008-selfhosting.md), [ADR 0018](adr/0018-backups-pgbackrest.md).

```
              Proxy-Stack            eine Instanz (Produktion, Staging, …)
Internet ─443/80─> caddy ──<projekt>-proxy──> web (Next.js) ──db (intern)──> postgres ──egress──> Object Storage (WAL, Backups)
                                                                              backup/restore-test (Einmal-Jobs) ──> Object Storage
```

| Dienst | Image | Zweck |
|---|---|---|
| `caddy` (eigener Stack, `infra/proxy`) | `caddy:2` | für alle Instanzen des Servers: HTTPS (Let's Encrypt), HSTS, HTTP→HTTPS, keine Zugriffslogs |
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
| `app_user` | `NOLOGIN`, Träger der Policies der App | – |
| `auth_service`, `import_service`, `job_service`, `job_queue`, `operator_service` | `NOLOGIN`, Anmeldeschicht ([ADR 0014](adr/0014-anmeldung.md)), Import-API ([ADR 0016](adr/0016-import-api.md)), Hintergrund-Jobs und pg-boss ([ADR 0019](adr/0019-hintergrund-jobs.md)) bzw. Betreiber-Oberfläche ([ADR 0021](adr/0021-betreiber-oberflaeche.md)); vorab angelegt, weil `app_owner` kein `CREATEROLE` hat (Liste `APP_ROLES` im Skript) | – |
| `app_login` | `LOGIN`, Mitglied aller `APP_ROLES` **ohne INHERIT** (Rechte nur nach `SET ROLE` durch `withTenant`/`withAuthService`), `statement_timeout` 30 s | App (`DATABASE_URL`) |

Der Smoke-Test prüft: `app_login` hat ohne `SET ROLE` keine Rechte, als `app_user` ohne Mandanten-Kontext keine Zeilen und darf keine Mandanten anlegen; Einladung (über `auth_service`) und Import-API (über `import_service`) funktionieren; `app_owner` sieht alles.

## Server einrichten (einmalig)

Wiederholbare Skripte für Ubuntu LTS oder Debian, in dieser Reihenfolge:

| Skript | Server | Zweck |
|---|---|---|
| `setup.sh` | beide | härtet jeden Server, auch ohne MalerHub |
| `setup-tang.sh` | Monitoring | gibt dem App-Server beim Start den Schlüssel für seinen Speicher frei |
| `setup-storage.sh` | App | verschlüsselter Speicher ([ADR 0037](adr/0037-speicher-verschluesseln.md)) |
| `setup-malerhub.sh` | beide | Benutzer und Ordner von MalerHub |

**Zuerst den Monitoring-Server** ([Schritte 1 bis 3](#monitoring-server-einrichten)), denn ohne ihn lässt sich der Speicher des App-Servers nicht einrichten. Seine übrigen Schritte brauchen die laufende App und kommen am Schluss.

1. **Server:** Standort Deutschland, AV-Vertrag mit dem Hoster, aktuelles Ubuntu LTS. Mindestens 4 vCPU / 8 GB RAM, weil die Images auf dem Server gebaut werden. Snapshots und Zusatz-Backups des Hosters nicht dazubuchen, die eigenen Backups reichen ([backup.md](backup.md)). Ist ein Backup fest enthalten, darf es laufen: Daten und Secrets sind darin verschlüsselt. Hoster-Konto mit 2FA schützen: Wer das Konto hat, hat den Server.
2. **SSH-Schlüssel hinterlegen** (vom eigenen Rechner) und Startpasswort ändern:
   ```bash
   ssh-keygen -t ed25519                    # falls noch keiner da ist, mit Passphrase
   ssh-copy-id <benutzer>@<server>
   ssh <benutzer>@<server> passwd           # Startpasswort aus der Mail des Hosters ersetzen
   ```
3. **Härten:** Skripte auf den Server kopieren und ausführen. `SSH_ALLOW_FROM` nur mit festen Adressen setzen, sonst weglassen.
   ```bash
   scp -r infra/server <benutzer>@<server>:server-setup
   ssh <benutzer>@<server>
   # ab hier auf dem Server, in dieser Sitzung:
   sudo ADMIN_USER="$USER" SSH_ALLOW_FROM="" server-setup/setup.sh
   ```
   `setup.sh` richtet ein: SSH nur mit Schlüssel und ohne root, Firewall für IPv4 und IPv6 (nur 80, 443, SSH), fail2ban, automatische Sicherheitsupdates (ab 21:00, Neustart um 22:00 nur bei Bedarf), Docker aus dem offiziellen Repo, 4 GB Auslagerungsdatei, Zeitzone, Protokolle mit IP-Adressen 14 Tage, Warnung ab 80 % Plattenbelegung. Ohne hinterlegten Schlüssel bricht `setup.sh` ab, bevor es etwas ändert.
   **Diese Sitzung offen lassen und in einem zweiten Fenster die Anmeldung testen.** Erst wenn sie klappt, die erste schließen. Klappt sie nicht: in der offenen Sitzung die beiden Rücknahme-Befehle aus der Ausgabe von `setup.sh` ausführen. Ist auch die weg, hilft die Notfall-Konsole des Hosters.
   Bietet der Hoster eine eigene Firewall, dort dieselben Ports freigeben (zweite Schicht). `ufw` bleibt aus: Docker veröffentlicht Ports daran vorbei.
   Verlangt `setup.sh` am Ende einen Neustart, jetzt ausführen (`sudo reboot`).

   **Speicher verschlüsseln**, bevor Daten oder Secrets auf den Server kommen. Die beiden Werte gibt `setup-tang.sh` auf dem Monitoring-Server aus. Vorher im Passwort-Manager ein Notfall-Passwort erzeugen (mindestens 20 Zeichen, ohne Umlaute):
   ```bash
   sudo TANG_URL=http://<monitoring-server>:7500 TANG_THUMBPRINT=<wert> server-setup/setup-storage.sh
   sudo server-setup/setup-malerhub.sh
   ```
   Danach die Sicherung des LUKS-Headers vom eigenen Rechner aus holen, offline ablegen und auf dem Server löschen:
   ```bash
   scp <benutzer>@<server>:luks-header-backup.img .
   ssh <benutzer>@<server> rm luks-header-backup.img
   ```
   `setup-malerhub.sh` legt den Benutzer `malerhub` ohne SSH und Passwort an (Gruppe `docker`, also faktisch root-Rechte) und die Ordner in `/opt`, `/etc` und `/var/lib`. Zum Schluss einmal `sudo reboot`: Der Server muss ohne Eingriff wiederkommen.
4. **Prüfen:** `sudo server-setup/check.sh` meldet jede Einstellung mit `ok` oder `FEHLER` (keine Secrets, keine IP-Adressen; die Ausgabe darf weitergegeben werden). Nach dem Deployment erneut ausführen.
5. **Repo klonen** als `malerhub` (`sudo -iu malerhub`): `ssh-keygen -t ed25519`, öffentlichen Schlüssel als Deploy-Key (nur lesend) im Repo eintragen, dann nach `/opt/malerhub` klonen. Ist das Repo privat, danach das [Token für die CI-Prüfung](#github-einrichten) hinterlegen.
6. **Object Storage:** zwei Buckets anlegen (privat): `…-pgbackrest` und `…-dumps` an einem **anderen** Standort, beide in Deutschland und möglichst bei einem anderen Anbieter als der Server (bei `…-dumps` beim Anlegen Object Lock aktivieren). Je Bucket eigene Zugangsschlüssel. Details: [backup.md](backup.md).
7. **Secrets:** `infra/scripts/new-env.sh production` legt `infra/.env` an (Rechte 600), erzeugt alle Passwörter und den `DATA_ENCRYPTION_KEY` in `infra/app.env`; Domains und Bucket-Zugangsdaten von Hand eintragen.
   `age-keygen -o /etc/malerhub/dump-age-identity.txt`, dann `chown root:999 … && chmod 640 …` (999 = `postgres` im Container); öffentlichen Schlüssel (`age1…`) als `DUMP_AGE_RECIPIENT` eintragen.
   Optionale App-Funktionen (Web Push, E-Mail, S3): in `infra/app.env` nur benötigte Zeilen setzen (`VAPID_*` usw.). `DATA_ENCRYPTION_KEY` ist Pflicht (Führerscheinfotos, Microsoft-Secrets), ohne ihn bricht das Deployment ab. Bei einer schon eingerichteten Instanz nachtragen (in `infra/`, nur wenn die Zeile fehlt): `test -e app.env || cp app.env.example app.env; chmod 600 app.env; printf '\nDATA_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" >> app.env`.
   Fotos (Führerscheinkontrolle nur bis zur Prüfung, Meldungen bis 90 Tage nach dem Erledigen) liegen im Volume `fotos` (nicht im Backup). Alternativ S3-kompatibler Object Storage: `STORAGE_DRIVER=s3` und `S3_*` in `app.env` (eigener privater Bucket ohne Versionierung und Object Lock, siehe [backup.md](backup.md)). Hintergrund-Jobs laufen in der App (`JOBS_ENABLED`, Standard an); E-Mails: ohne Konfiguration nur Log; für echten Versand `MAIL_TRANSPORT=smtp`, `SMTP_*` und `MAIL_FROM` in `app.env` (Port 587 mit STARTTLS: viele Hoster sperren ausgehend 25 und 465). Prüfen: `docker compose logs web | grep -i "E-Mail"` nach dem nächsten Job-Lauf. Job-Pings (`JOB_PING_URLS`) und Alarm (`ALERT_WEBHOOK_URL`): siehe „Überwachung und Alarm“.
   **Offline ablegen** (Passwort-Manager, getrennt vom Server): `BACKUP_CIPHER_PASS`, die age-Identität, Bucket-Zugangsdaten, `DATA_ENCRYPTION_KEY`, dazu Notfall-Passwort und Header-Sicherung des Speichers (Schritt 3). Ohne die ersten drei ist kein Restore möglich; ohne `DATA_ENCRYPTION_KEY` müssen Entra-Secrets neu eingetragen und offene Führerscheinfotos neu aufgenommen werden.
8. **DNS:** A/AAAA-Record der Domain auf den Server, bevor der Proxy sie bekommt (Zertifikat). Die Domain muss vor der ersten Einladung endgültig sein: Passkeys gelten nur für die Adresse, unter der sie angelegt wurden. Keine Standardadresse des Hosters verwenden.
9. **Proxy** (als `malerhub`, eigener Klon, einmal je Server): Repo nach `/opt/malerhub-proxy` klonen, `cp infra/proxy/.env.example infra/proxy/.env`, `ACME_EMAIL` eintragen, dann
   ```bash
   cd /opt/malerhub-proxy
   infra/proxy/proxy.sh up
   infra/proxy/proxy.sh add malerhub-production app.example.de --custom-domains
   ```
   Der erste Name ist `COMPOSE_PROJECT_NAME` aus der `infra/.env` der Instanz, danach folgen alle ihre Adressen. `--custom-domains` erlaubt eigene Adressen der Betriebe (höchstens eine Instanz je Server). Erneutes `add` ersetzt den Eintrag, also immer alle Adressen und Schalter angeben.
10. **Erstes Deployment** (als `malerhub` in `/opt/malerhub`): `ALLOW_WITHOUT_RESTORE_TEST=1 infra/scripts/release.sh`
11. **Erster Betrieb und Admin:** Mandant per SQL als `app_owner` anlegen, dann `infra/scripts/tool.sh invite --tenant <slug> --new-admin "Name"`; den ausgegebenen Link der Person geben. Weitere Betreiber-Skripte: `tool.sh import-key` (Schlüssel für den Sync-Dienst; Einrichtung im Büro: [winworker-sync.md](winworker-sync.md)), `tool.sh module` (Modul ein-/ausschalten), `ENTRA_CLIENT_SECRET=… tool.sh entra` (Microsoft-Anmeldung; Secret nur in der Shell, nie in einer Datei).
12. **Backups starten:** `docker compose -f infra/compose.yaml exec postgres mh-backup init`, dann `infra/scripts/backup-job.sh full`, `… dump`, `… restore-test`.
13. **Timer** für Backups und Alarm, dazu der Dienst für weitere Deployments: `sudo cp infra/systemd/* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now malerhub-backup-full.timer malerhub-backup-diff.timer malerhub-dump.timer malerhub-restore-test.timer`
14. **Betreiber-Oberfläche (optional, [ADR 0021](adr/0021-betreiber-oberflaeche.md)):** DNS-Eintrag für eine eigene Subdomain (z. B. `betreiber.example.de`) auf den Server, `MALERHUB_OPERATOR_DOMAIN` in `infra/.env` setzen, beim Proxy als weitere Adresse eintragen (`proxy.sh add malerhub-production app.example.de betreiber.example.de --custom-domains`), deployen. Konto anlegen: `infra/scripts/tool.sh operator --new "Name"`, Link auf dem eigenen Gerät öffnen und Passkey einrichten. Danach gehen Betrieb anlegen, Module, Import-Schlüssel, Entra und erster Admin auch im Browser. Sperren: `tool.sh operator --disable <id>`. Optional den Host in Caddy zusätzlich auf feste IP-Adressen beschränken.

15. **Eigene Adresse eines Betriebs (optional, [ADR 0022](adr/0022-eigene-domains.md)):** Schritt für Schritt unter „Eigene Adresse für einen Betrieb einrichten“.

### Was liegt wo?

Grunddienste nutzen die Standardorte ihres Pakets, damit sich jeder Administrator ohne Projektwissen zurechtfindet. Nur was zu MalerHub gehört, heißt `malerhub`. Jede angelegte Datei nennt oben das Skript, von dem sie stammt (außer JSON, `20auto-upgrades` und `logrotate.d`).

| Bereich | Datei | Nachsehen |
|---|---|---|
| Firewall | `/etc/nftables.conf` | `systemctl status nftables`, `sudo nft list table inet filter` |
| SSH | `/etc/ssh/sshd_config.d/00-hardening.conf` | `sudo sshd -T` |
| Sperre nach Fehlversuchen | `/etc/fail2ban/jail.local` | `sudo fail2ban-client status sshd` |
| Sicherheitsupdates | `/etc/apt/apt.conf.d/20auto-upgrades`, `52unattended-upgrades-local` | `/var/log/unattended-upgrades/`, `systemctl list-timers` |
| Kernel | `/etc/sysctl.d/90-hardening.conf` | `sysctl <name>` |
| Systemprotokoll | `/etc/systemd/journald.conf.d/retention.conf` | `journalctl` |
| Aufbewahrung in `/var/log` | `/etc/logrotate.d/{rsyslog,fail2ban,wtmp,btmp}` (Dateien der Pakete, angepasst) | `sudo logrotate -d /etc/logrotate.conf` |
| Docker | `/etc/docker/daemon.json` | `docker info`, `docker ps` |
| Verschlüsselter Speicher (App-Server) | `/var/lib/luks/storage.img`, `/etc/luks-storage.conf`, `/etc/fstab`, `/usr/local/sbin/storage-unlock`, `/etc/systemd/system/storage-*`, `/etc/apt/apt.conf.d/53unattended-upgrades-storage` | `journalctl -u storage-unlock`, `sudo cryptsetup status storage`, `findmnt` |
| Freigabe des Speichers (Monitoring-Server) | `/var/lib/tang`, `/etc/nftables.d/tang.nft`, `/etc/systemd/system/tangd.socket.d/override.conf` | `systemctl status tangd.socket`, `sudo tang-show-keys 7500` |
| Plattenwarnung | `/usr/local/sbin/disk-check`, `/etc/systemd/system/disk-check.*` | `systemctl status disk-check` |
| Angepasste Paket-Units | `/etc/systemd/system/<unit>.d/override.conf` | `systemctl cat nftables apt-daily-upgrade.timer` |
| MalerHub: Code, Konfiguration | `/opt/malerhub` (Produktion), `/opt/malerhub-staging` (jeweils `infra/.env`) | im Ordner `infra/`: `docker compose ps` |
| MalerHub: Proxy, Adressen aller Instanzen | `/opt/malerhub-proxy` (`infra/proxy/.env`, `infra/proxy/sites/`) | `infra/proxy/proxy.sh list`, im Ordner `infra/proxy/`: `docker compose logs` |
| MalerHub: Schlüssel, Berichte | `/etc/malerhub`, `/var/lib/malerhub` | |
| MalerHub: Deployment | `/usr/local/sbin/malerhub-release`, `/etc/systemd/system/malerhub-release@.service`, `/etc/malerhub/github-token` | letzte Ausgabe je Instanz: `/var/lib/malerhub/deployments/` |
| MalerHub: Backup-Timer | `/etc/systemd/system/malerhub-*` | `systemctl list-timers 'malerhub-*'` |

Firewall ändern: `/etc/nftables.conf` bearbeiten, `sudo nft -c -f /etc/nftables.conf` prüft, `sudo systemctl reload nftables` übernimmt. Kein `flush ruleset` einbauen und nicht von Hand ausführen: Das löscht auch die Regeln von Docker, danach ist die App bis zu `systemctl restart docker` nicht erreichbar. Dauerhafte Änderungen gehören zusätzlich in `infra/server/setup.sh`, sonst überschreibt sie der nächste Lauf.

## Verschlüsselter Speicher

Daten und Secrets liegen in einer mit LUKS verschlüsselten Datei. Beim Start holt der Dienst `storage-unlock` die Freigabe vom Tang-Dienst auf dem Monitoring-Server, danach starten Docker und App ([ADR 0037](adr/0037-speicher-verschluesseln.md)). Unverschlüsselt sind nur System, `/var/log` und die Homes der Administratoren: **dort keine Secrets oder Kundendaten ablegen**, auch nicht vorübergehend. Auch keine Secrets in eine Befehlszeile mit `sudo` schreiben, `sudo` protokolliert sie in `/var/log`.

**Die App kommt nach einem Neustart nicht wieder.** Per SSH anmelden (das geht auch bei gesperrtem Speicher) und `sudo server-setup/check.sh` oder `journalctl -u storage-unlock -b` ansehen.

1. Läuft der Monitoring-Server? Dort `systemctl status tangd.socket`. Sobald er antwortet, startet die App innerhalb von 30 Sekunden von selbst.
2. Dauert das zu lange, von Hand entsperren (Notfall-Passwort): `sudo storage-unlock --passphrase`. Docker und App starten danach von selbst.
3. Solange der Speicher gesperrt ist, keine Pakete einspielen und keine Setup-Skripte ausführen: `docker`-Befehle warten dann auf den Speicher.

| Fall | Vorgehen |
|---|---|
| Alarm `storage-reboot` | Um 22:00 gab es keine Freigabe (oder die Updates liefen noch nach 23:00). Ein nötiger Neustart ist ausgefallen und wird am nächsten Abend wieder versucht. Monitoring-Server prüfen, dann `sudo storage-unlock --check`. Bleibt das liegen, fehlen Sicherheitsupdates. |
| Monitoring-Server ersetzt oder umgezogen | Dort `setup-tang.sh`, auf dem App-Server `setup-storage.sh` mit den neuen Werten. Fragt nach dem Notfall-Passwort und legt eine neue Header-Sicherung an, die alte vernichten. |
| Adresse des App-Servers geändert | auf dem Monitoring-Server `setup-tang.sh` mit der neuen `APP_SERVER_ADDR` |
| Tang-Schlüssel erneuern (jährlich oder bei Verdacht) | auf dem Monitoring-Server `sudo /usr/libexec/tangd-rotate-keys -d /var/lib/tang` und `setup-tang.sh`, auf dem App-Server `setup-storage.sh` mit dem neuen Fingerabdruck. Klappt danach `storage-unlock --check`, auf dem Monitoring-Server die alten Schlüssel löschen: `sudo find /var/lib/tang -name '.*.jwk' -delete`. Erst damit sind alte Kopien wertlos. |
| Notfall-Passwort ändern | `sudo cryptsetup luksChangeKey /var/lib/luks/storage.img`, danach neue Header-Sicherung: `sudo cryptsetup luksHeaderBackup /var/lib/luks/storage.img --header-backup-file <datei>`. Die alte vernichten, in ihr gilt das alte Passwort weiter. |
| LUKS-Header beschädigt | Sicherung auf den Server kopieren, `sudo cryptsetup luksHeaderRestore /var/lib/luks/storage.img --header-backup-file <datei>` |
| Hoster-Konto oder Server in fremder Hand | auf dem Monitoring-Server sofort `sudo systemctl disable --now tangd.socket`. Kopien lassen sich dann nicht mehr entsperren, ein laufender Server bleibt offen. |
| Notfall-Passwort und Tang verloren | Daten sind nicht lesbar: neuer Server, Wiederherstellung aus dem Backup ([backup.md](backup.md), C) |

Nur auf dem echten Server prüfbar, nach dem Einrichten einmal durchspielen: Neustart ohne Eingriff, Neustart mit gestopptem Tang samt Entsperren von Hand, Zugang über die Notfall-Konsole des Hosters und die Wiederherstellung eines Hoster-Backups.

## Weitere Instanzen (Staging, Demo)

Alle Instanzen nutzen dieselbe `compose.yaml` und dieselben Skripte, nur `infra/.env` unterscheidet sich ([ADR 0036](adr/0036-staging-auf-einem-server.md)). Sie hängen nicht voneinander ab: Staging lässt sich vor der Produktion, daneben oder auf einem eigenen Server einrichten.

1. DNS-Eintrag für z. B. `staging.example.de`. Läuft auf dem Server noch kein Proxy: Schritte 1 bis 5 und 9 aus „Server einrichten“.
2. Als `malerhub` dasselbe Repo nach `/opt/malerhub-staging` klonen, `infra/scripts/new-env.sh staging` (erzeugt auch den eigenen `DATA_ENCRYPTION_KEY`), in `infra/.env` `MALERHUB_DOMAIN` setzen.
3. Beim Proxy eintragen: `/opt/malerhub-proxy/infra/proxy/proxy.sh add malerhub-staging staging.example.de --noindex`.
4. `infra/scripts/deploy.sh` (in `/opt/malerhub-staging`).
5. Demo-Daten: `cd infra && docker compose --profile demo run --rm --build demo`, danach Einladung mit `scripts/tool.sh invite --tenant muster-maler --email aoffice@example.test`.

Eine dritte Instanz geht genauso: eigener Ordner `/opt/malerhub-<name>`, in der `.env` eigener `COMPOSE_PROJECT_NAME` und eigene Adresse.

**Abnahme:** `deploy.sh <commit>` auf Staging und dort durchklicken. Das ist unabhängig von der Produktion und keine technische Voraussetzung für sie.

- Nie Produktionsdaten oder -Secrets übernehmen, keine echten Push- oder SMTP-Zugänge eintragen.
- Zurücksetzen: `docker compose --profile demo down -v` in `/opt/malerhub-staging/infra`, dann Schritt 4 und 5.
- Entfernen: `docker compose --profile demo down -v`, dann `proxy.sh remove malerhub-staging`. Andere Instanzen bleiben erreichbar.

## Eigene Adresse für einen Betrieb einrichten

Betriebe können die App unter einer eigenen Adresse nutzen (z. B. `app.betrieb.de`). Nur der Betreiber trägt sie ein ([ADR 0022](adr/0022-eigene-domains.md)); es gibt keine automatischen Subdomains.

| Schritt | Wer | Was |
|---|---|---|
| 1 | Betreiber | Betreiber-Oberfläche, Betrieb öffnen, Abschnitt „Eigene Adresse“: Adresse eintragen (ohne `https://`). Die Seite zeigt zwei DNS-Einträge. |
| 2 | Betrieb (DNS-Anbieter) | `CNAME <adresse> → <App-Host>` (der angezeigte Host) und `TXT _malerhub-verify.<adresse> = <angezeigter Wert>` anlegen. |
| 3 | Betreiber | „DNS prüfen und bestätigen“. Erst danach gilt die Adresse; schlägt die Prüfung fehl, ist der Eintrag noch nicht sichtbar (Wartezeit bis zur TTL abwarten, Schreibweise des TXT-Namens prüfen). |
| 4 | automatisch | Das Zertifikat holt Caddy beim ersten Aufruf der Adresse (on-demand TLS, nur für bestätigte Adressen). Der erste Aufruf kann einige Sekunden dauern. Bei Fehlern: `docker compose logs caddy` in `/opt/malerhub-proxy/infra/proxy`. |
| 5 | Betreiber | **Alle Personen des Betriebs brauchen neue Einladungslinks:** Passkeys gelten nur für die Adresse, unter der sie angelegt wurden. Der Admin des Betriebs setzt unter Team im Drei-Punkte-Menü „Zugang zurücksetzen (Handy verloren)“ und verschickt die Links; den ersten Admin lädt der Betreiber neu ein (`tool.sh invite --tenant <slug> --new-admin "Name"` oder in der Betreiber-Oberfläche). |
| 6 | Betrieb mit Microsoft-Anmeldung | In der Entra-App-Registrierung die Umleitungs-URI (Web) `https://<adresse>/api/auth/entra/callback` ergänzen; die Betreiber-Oberfläche zeigt sie im Abschnitt „Microsoft-Anmeldung“. |

Hinweise:

- **Apex-Domain** (`betrieb.de` ohne Subdomain): kein CNAME möglich, stattdessen A/AAAA auf den Server (oder eine Subdomain wie `app.betrieb.de` nehmen).
- **Adresse ändern** setzt die Bestätigung zurück (neu bestätigen, Schritte 2 und 3). Auch **Entfernen** (zurück auf die gemeinsame Adresse) macht neue Einladungslinks nötig.
- Links in E-Mails und Einladungen zeigen auf die bestätigte eigene Adresse, sonst auf `APP_URL`.
- Auf der eigenen Adresse bekommen nur Personen dieses Betriebs eine Sitzung.

## Deployment

**Produktion** (vorher Skill `release-check`), auf dem Server mit dem eigenen Benutzer:

```bash
sudo malerhub-release
```

Ausgeliefert wird immer der aktuelle Stand von `main`, und nur, wenn die Workflows „CI“ und „Infra“ für genau diesen Commit grün sind ([ADR 0038](adr/0038-deployment-vom-server-aus.md)). Ein Merge allein löst nichts aus. Bricht die SSH-Verbindung ab, läuft das Deployment weiter; derselbe Befehl zeigt es wieder an. Die letzte Ausgabe liegt in `/var/lib/malerhub/deployments/malerhub.log`. Sie kann bei Fehlern Werte aus der Datenbank enthalten, also nicht ungelesen weitergeben.

**Andere Instanz mit dem Stand von `main`:** `sudo malerhub-release malerhub-staging`.

**Bestimmter Stand** (Staging, Notfall), als `malerhub` im Ordner der Instanz, ohne Prüfung von Branch und CI:

```bash
infra/scripts/deploy.sh <commit>
```

`deploy.sh` ist für alle Instanzen gleich, auch `malerhub-release` ruft es auf. Es bricht ab, wenn die Konfiguration unvollständig ist (`infra/scripts/check-config.sh`, in der Produktion sind Backups Pflicht), die Instanz nicht beim Proxy eingetragen ist oder bei eingeschalteten Backups der letzte Restore-Test älter als 31 Tage oder fehlgeschlagen ist. Danach: Code holen → Images bauen (je Instanz eigene, alte werden danach entfernt) → Restore-Punkt `deploy-<commit>` → Rollen (`mh-db-roles`) → Migrationen → Dienste neu starten (`--wait`) → Health-Check über HTTPS. Es läuft immer nur ein Deployment gleichzeitig, der Neustart um 22:00 wartet auf den Dienst.

**Rollback:**
- Normal: Änderung per Revert-PR auf `main` zurücknehmen, CI abwarten, `sudo malerhub-release`.
- Notfall, oder GitHub ist nicht erreichbar: `infra/scripts/deploy.sh <vorheriger-commit>`. Alte Images werden nicht aufbewahrt, der Stand wird neu gebaut; dafür müssen die Paketquellen erreichbar sein. Danach `main` in Ordnung bringen, sonst liefert das nächste Deployment den Fehler wieder aus.
- Migrationen laufen nur vorwärts. Hat eine Migration Daten beschädigt: Point-in-Time-Recovery auf den Restore-Punkt `deploy-<commit>` ([backup.md](backup.md)).

### GitHub einrichten

**Token für die CI-Prüfung** (Pflicht, sobald das Repo privat ist):
1. GitHub, eigenes Profilbild → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
2. Ablauf höchstens ein Jahr (Erinnerung im Kalender), Repository access: „Only select repositories“, nur dieses Repo. Permissions → Repository permissions → **Actions: Read-only**, sonst nichts.
3. Auf dem Server hinterlegen. Der zweite Befehl wartet auf das Token: einfügen, Enter, dann Strg+D. So steht es weder im Verlauf noch im Systemprotokoll.
   ```bash
   sudo install -m 640 -o root -g malerhub /dev/null /etc/malerhub/github-token
   ```
   ```bash
   sudo tee /etc/malerhub/github-token >/dev/null
   ```

Ist es abgelaufen, bricht `malerhub-release` ab, die laufende App ist nicht betroffen.

**Branch-Schutz für `main`** (öffentliche Repos kostenlos, private nur mit bezahltem Tarif): Repo → Settings → Rules → Rulesets → New branch ruleset.
1. Name „main“, Enforcement status „Active“, Target branches: „Include default branch“, Bypass list leer.
2. Einschalten: „Restrict deletions“, „Block force pushes“, „Require a pull request before merging“ (Required approvals: 0, die eigenen PRs kann niemand selbst freigeben) und „Require status checks to pass“.
3. Als Status-Checks eintragen: „Lint, Typecheck, Unit/Integration (PGlite)“, „Migrationen + RLS gegen echtes Postgres“, „E2E (Playwright, Android-Viewport, PGlite)“. Die Checks aus „Infra“ nicht: Sie laufen in PRs nur bei passenden Dateien und blockierten sonst alle anderen. `malerhub-release` prüft sie auf `main`.

**Repo privat stellen:** vorher Tarif und Budget klären. CI-Minuten kosten dann, in den Abrechnungseinstellungen ein Budget mit „Stop usage when budget limit is reached“ setzen. Ist es aufgebraucht, läuft keine CI und damit kein `malerhub-release`; der Notfallweg geht weiter. Bereits vorhandene Klone per `https://` auf dem Server brauchen einen Deploy-Key: `git remote set-url origin git@github.com:<besitzer>/<repo>.git`.

## Updates

- **Basis-Images** (Postgres-Minor, Node): `deploy.sh` baut mit `--pull`.
- **Proxy:** monatlich in `/opt/malerhub-proxy`: `git pull`, `(cd infra/proxy && docker compose pull)`, `infra/proxy/proxy.sh up`. Ein neues Caddy-Image startet ihn neu (wenige Sekunden, alle Instanzen), eine geänderte Konfiguration lädt er ohne Unterbrechung.
- **CI:** Renovate/CI-Job „Infra“ prüft wöchentlich.
- **Postgres-Major-Upgrade:** nicht automatisch. Über `pg_dump`/Restore oder `pg_upgrade` in einem eigenen, geplanten Schritt; danach neues Full-Backup und `mh-backup init` (neue Stanza-Version).
- **Server:** Sicherheitsupdates des Betriebssystems laufen automatisch ab 21:00. Verlangt ein Update einen Neustart (meist der Kernel), startet der Server um 22:00 neu, der App-Server nur, wenn der Tang-Server unmittelbar davor antwortet ([Verschlüsselter Speicher](#verschlüsselter-speicher)): nach Feierabend, mit der Nacht als Puffer und vor den Backups (01:30 bis 05:00). Alle Dienste starten von selbst wieder; dass etwas hängt, meldet nur das Monitoring. Docker kommt aus einem eigenen Repo und wird bewusst nicht automatisch aktualisiert: monatlich `sudo apt update && sudo apt upgrade`, danach `check.sh`.

## Logs und Überwachung

- Container-Logs: `docker compose logs`, rotiert (5 × 10 MB je Dienst). Caddy schreibt keine Zugriffslogs (IP-Adressen sind personenbezogen); Postgres loggt ohne `DETAIL` (`log_error_verbosity=terse`), damit keine Werte wie E-Mail-Adressen im Log landen.
- Fehlgeschlagene Backup-Jobs: `malerhub-alert@.service` schreibt ins Journal und ruft optional `ALERT_WEBHOOK_URL` auf (z. B. eigenes Uptime Kuma/ntfy; ein externer Dienst nur mit AV-Vertrag und ohne Personendaten).
- Hintergrund-Jobs (pg-boss) und Erreichbarkeit: siehe „Überwachung und Alarm“. Plattenplatz: `disk-check.timer` scheitert ab 80 % Belegung und meldet das über `malerhub-alert@.service`.
- **Betreiber-Übersicht** (`https://<MALERHUB_OPERATOR_DOMAIN>/betreiber`, [ADR 0033](adr/0033-betreiber-uebersicht.md)): Stand der Jobs und Zeitpläne (mit „Ausführen“), Warteschlangen, Sync-Läufe aller Betriebe und Systemprüfungen auf einen Blick. Sie ersetzt die Alarme nicht, sondern zeigt nach einem Alarm, wo es klemmt. Fehlertexte stehen weiter nur in `docker compose logs web`.

## Überwachung und Alarm

Drei Signale, alle ohne Personendaten, ohne Mandantennamen und ohne Fehlertexte:

| Signal | Quelle | Alarm, wenn |
|---|---|---|
| Erreichbarkeit | Uptime Kuma prüft `https://<domain>/api/health` | keine Antwort oder nicht `200` |
| Job lebt | jeder pg-boss-Job ruft nach Erfolg seine Push-URL auf (`JOB_PING_URLS`) | Ping bleibt länger als das Intervall aus |
| Job gescheitert | App schickt nach dem letzten Versuch (auch bei Zeitüberschreitung) oder bei Teilfehlern eine Meldung an `ALERT_WEBHOOK_URL` | sofort |

`/api/health` prüft App und Datenbank (`SELECT 1` über die App-Rolle) und antwortet `200 {"status":"ok","db":"ok","version":"<commit>","instance":"<projekt>"}` bzw. `503` ohne Details. Caddy und `deploy.sh` nutzen denselben Endpunkt. Eine Prüfung über eine eigene Betriebs-Domain ist nicht nötig, es ist dieselbe App.

**Warum eine URL je Job:** Uptime Kuma vergibt für jeden Push-Monitor ein eigenes zufälliges Token, eine Basis-URL mit angehängtem Jobnamen passt dazu nicht (und ein erratbarer Name statt Token ließe Fremde „alles in Ordnung“ melden). Healthchecks funktioniert genauso (eine Ping-URL je Check). Deshalb `JOB_PING_URLS` mit `queue-name=URL`-Paaren in `infra/app.env`; nicht genannte Jobs pingen nicht, unbekannte Namen meldet die App beim Start als Warnung. Ohne Wert passiert nichts.

**Verhalten der App:**
- Ping: `GET` auf die URL nach jedem erfolgreichen Lauf (auch wenn nichts zu tun war), Timeout 10 s. Fehler beim Ping oder Alarm lassen den Job nicht scheitern; im Log steht nur Job-Name und Fehlerart, nie die URL (enthält das Token).
- Fehlschlag: Jeder gescheiterte Versuch steht im Log (`Jobs: <job> fehlgeschlagen (Versuch n von 4, <Fehlerart>)`). pg-boss wiederholt dreimal (Abstand 1 bzw. 5 min); erst wenn der vierte Versuch scheitert, geht per `POST` (Klartext, wie `infra/scripts/alert.sh`) an `ALERT_WEBHOOK_URL`: `MalerHub: Job <job> fehlgeschlagen (<Zeitpunkt UTC>). Details: docker compose logs web`. Versuch und Limit liest die App aus dem Job (pg-boss), nicht aus einer eigenen Konstante.
- Zeitüberschreitung: Läuft ein Lauf länger als die Ablaufzeit der Queue (pg-boss-Standard 15 min), verbucht pg-boss den Versuch als gescheitert und wiederholt ihn, auch wenn der Lauf danach noch normal endet. Dann gibt es keinen Ping, im Log steht `Jobs: <job> abgebrochen (Versuch n von 4, Zeitüberschreitung)`, und nach dem letzten Versuch kommt der Alarm `MalerHub: Job <job> fehlgeschlagen, Zeitüberschreitung (…)`. Dasselbe kann beim Herunterfahren der App passieren (laufender Job wird abgebrochen).
- Teilfehler: Jobs, die Betriebe einzeln abarbeiten, lassen einen Fehler in einem Betrieb die anderen nicht aufhalten. `license-check-tick`, `reports-tick`, `reminders-tick`, `announcements-tick`, `training-tick` und `quiet-hours-release` scheitern danach trotzdem als Ganzes (Wiederholung, Alarm wie oben). `winworker-apply` endet normal (übernommene Betriebe bleiben übernommen, der nächste Lauf versucht die übrigen erneut): Er pingt, und zusätzlich geht bei jedem solchen Lauf `MalerHub: Job winworker-apply für <n> Betrieb(e) fehlgeschlagen (…)` an `ALERT_WEBHOOK_URL`. Nur die Anzahl, keine Betriebsnamen, IDs oder Fehlertexte; welche Fehlerart es war, steht im Log (`Jobs: WinWorker-Übernahme – …`).
- `ALERT_WEBHOOK_URL` steht in `infra/.env` und gilt für Backup- und Job-Alarme; Compose reicht sie an `web` weiter. Die App prüft beim Start, ob der Wert eine gültige URL ist (ein ungültiger Wert verhindert den Start, ebenso ein ungültiges `JOB_PING_URLS`). `http://` bleibt für `ALERT_WEBHOOK_URL` erlaubt, weil `alert.sh` es schon immer akzeptiert; über das Internet trotzdem nur `https://` verwenden (die URL kann ein Token enthalten).

### Einrichtung

Uptime Kuma und ntfy laufen auf einem eigenen Monitoring-Server: siehe [„Monitoring-Server einrichten“](#monitoring-server-einrichten) unten ([ADR 0027](adr/0027-monitoring-uptime-kuma.md)).

### Reaktion auf Alarme

| Alarm | Erste Schritte |
|---|---|
| `/api/health` down | `docker compose -f infra/compose.yaml ps`; `logs web` und `logs postgres`. `503` = Datenbank nicht erreichbar (Postgres läuft? Platte voll?). Keine Antwort = Proxy (`docker compose ps` in `/opt/malerhub-proxy/infra/proxy`), Server oder DNS. Nach einem Deployment: [Rollback](#deployment). |
| Push-Monitor eines Jobs ausgeblieben | Läuft die App (`/api/health`)? `docker compose logs web \| grep "Jobs:"`: steht dort „Start fehlgeschlagen“, laufen gar keine Jobs (Datenbank-Rollen `job_service`/`job_queue`, `JOBS_ENABLED`). Fehlen nur Pings: Netz vom App-Server zum Monitor-Server (Log `Ping für … fehlgeschlagen`). Alle Jobs gleichzeitig = meist App oder Monitor-Server, ein einzelner = dieser Job. |
| `Job <job> fehlgeschlagen, Zeitüberschreitung` | Lauf dauert länger als die Ablaufzeit: Datenbank langsam oder gesperrt (`pg_stat_activity`), Object Storage oder SMTP hängt, ungewöhnlich große Datenmenge (z. B. erster WinWorker-Stand). Ursache beheben; dauert ein Lauf regulär länger, `expireInSeconds` der Queue erhöhen (Code-Änderung). |
| `Job winworker-apply für <n> Betrieb(e) fehlgeschlagen` | `docker compose logs web \| grep "WinWorker-Übernahme"` zeigt die Fehlerarten. Welche Betriebe betroffen sind, steht bewusst weder im Alarm noch im Log; ob der neueste Stand übernommen wurde, zeigt die Seite „WinWorker-Importe“ im jeweiligen Betrieb. Kommt alle 15 min erneut, bis die Ursache behoben ist. |
| `Job <job> fehlgeschlagen` | `docker compose logs web \| grep "<job>"` zeigt die Fehlerart je Versuch. Jobs sind idempotent: Ist die Ursache behoben (z. B. Datenbank wieder da), holt der nächste geplante Lauf alles nach. Häufige Ursachen: Datenbank/Platte, Object Storage (`S3_*`), SMTP. Bleibt es, Inhalt nur mit Betreiber-Rechten in `pgboss.job` (Spalte `output`) ansehen, nichts davon in Tickets kopieren. |
| Job `storage-reboot` fehlgeschlagen, oder `/api/health` down seit 22:00 | Freigabe des Speichers fehlt: [Verschlüsselter Speicher](#verschlüsselter-speicher). |
| Backup-Alarm | siehe [backup.md](backup.md). |

Der Ping von `winworker-apply` zeigt nur, dass der Job läuft, nicht dass der Sync-Dienst im Büro Daten schickt. Ob neue Stände ankommen, zeigt die Seite „WinWorker-Importe“.

Fällt der Monitoring-Server selbst aus, kommt kein Alarm. Deshalb einmal pro Woche kurz `https://<MONITOR_DOMAIN>` öffnen (alle Monitore grün?) und Statusmails des Hosters für beide Server abonnieren.

## Monitoring-Server einrichten

Eigener kleiner Server, **nicht** der App-Server: Fällt der App-Server aus, muss der Alarm trotzdem kommen. Alles liegt in `infra/monitoring/` ([ADR 0027](adr/0027-monitoring-uptime-kuma.md)).

```
App-Server ─443─> caddy ──> uptime-kuma   (Oberfläche, Push-URLs der Jobs, prüft /api/health)
                        └─> ntfy          (ALERT_WEBHOOK_URL, Benachrichtigungen ans Handy)
```

| Dienst | Image | Härtung |
|---|---|---|
| `caddy` | `caddy:2.11.9` (Digest fest) | HTTPS, HSTS wie App-Stack, keine Zugriffslogs, `cap_drop: ALL` + `NET_BIND_SERVICE` |
| `uptime-kuma` | `louislam/uptime-kuma:2.5.13-slim-rootless` (Digest fest) | läuft als `node`, Dateisystem schreibgeschützt (außer Volume `kuma_data`), `cap_drop: ALL`, kein veröffentlichter Port |
| `ntfy` | `binwiederhier/ntfy:v2.38.4` (Digest fest) | Zugriff nur mit Konto/Token (`deny-all`), keine Registrierung, keine Anhänge, schreibgeschützt (außer `ntfy_data`), `cap_drop: ALL`, kein veröffentlichter Port |

Alle mit `no-new-privileges`. Updates: neuen Tag prüfen (Kuma nur stabile 2.x, keine Beta), Digest mit `docker buildx imagetools inspect <image>:<tag>` in `compose.yaml` eintragen, per PR. CI (Workflow „Infra“) prüft Compose-Datei, Caddyfile und `backup.sh`.

1. **Server bestellen** (Kosten, Freigabe liegt vor): kleinster Cloud-Server in Deutschland (amd64 oder Arm, die Images gibt es für beide), Ubuntu LTS. **Anderer Hoster als der App-Server:** Hier liegt die Freigabe für dessen verschlüsselten Speicher. Keine Snapshots (eigenes Backup, Schritt 9).
2. **Härten:** wie beim App-Server (Schritte 2 bis 4 in „Server einrichten“), aber mit `setup-tang.sh` statt `setup-storage.sh`:
   ```bash
   sudo APP_SERVER_ADDR=<IPv4 des App-Servers> server-setup/setup-tang.sh
   sudo server-setup/setup-malerhub.sh
   ```
   Die ausgegebenen Werte `TANG_URL` und `TANG_THUMBPRINT` braucht der App-Server. Bietet der Hoster eine eigene Firewall, dort Port 7500 nur für den App-Server freigeben.
3. **Repo** als `malerhub` nach `/opt/malerhub` klonen (Deploy-Key, nur lesend); genutzt werden nur `infra/monitoring/` und der Alarm bei voller Platte: `sudo cp /opt/malerhub/infra/systemd/malerhub-alert@.service /etc/systemd/system/ && sudo systemctl daemon-reload`.
4. **DNS:** A/AAAA-Records für zwei Subdomains auf den Monitoring-Server, z. B. `status.example.test` (Uptime Kuma) und `ntfy.example.test` (ntfy).
5. **Konfiguration und Start** (als `malerhub`):
   ```bash
   cd /opt/malerhub/infra/monitoring
   cp .env.example .env && chmod 600 .env   # MONITOR_DOMAIN, NTFY_DOMAIN, ACME_EMAIL
   docker compose up -d && docker compose ps
   ```
6. **ntfy-Konten** (Topic `malerhub-alarm`, Passwort wird abgefragt):
   ```bash
   docker compose exec ntfy ntfy user add betreiber             # Handy: nur lesen
   docker compose exec ntfy ntfy access betreiber malerhub-alarm ro
   docker compose exec ntfy ntfy user add melder                # App-Server und Uptime Kuma: nur schreiben
   docker compose exec ntfy ntfy access melder malerhub-alarm wo
   docker compose exec ntfy ntfy token add melder               # gibt tk_… aus
   ```
   ntfy-App auf dem Handy des Betreibers: eigener Server `https://<NTFY_DOMAIN>`, Konto `betreiber`, Topic `malerhub-alarm` abonnieren. Android braucht nichts weiter. iPhone: Sofort-Benachrichtigungen für eigene Server laufen nur über das Weiterleiten an ntfy.sh (`NTFY_UPSTREAM_BASE_URL`, überträgt nur Topic-Hash und Nachrichten-ID). Das ist ein externer Dienst und erst nach Rückfrage einzuschalten; sonst Benachrichtigung per Mail (Schritt 7).
7. **Uptime Kuma** (`https://<MONITOR_DOMAIN>`): beim ersten Aufruf sofort Admin-Konto anlegen (starkes Passwort), danach unter Einstellungen → Sicherheit 2FA einschalten. Datenbank: SQLite (ist vorgegeben).
   - **Benachrichtigung** (Einstellungen → Benachrichtigungen, „Standard für neue Monitore“): Typ ntfy, Server `https://<NTFY_DOMAIN>`, Topic `malerhub-alarm`, Authentifizierung per Zugriffstoken des Kontos `melder`. Alternativ oder zusätzlich SMTP (Postfach des Betreibers, Port 587 mit STARTTLS). Keine Dienste außerhalb der EU ohne AV-Vertrag.
   - **HTTP-Monitor** „MalerHub App“: Typ „HTTP(s) - Schlüsselwort“, `https://<MALERHUB_DOMAIN>/api/health`, Schlüsselwort `"status":"ok"`, alle 60 s, Wiederholungen 2 (Alarm nach 3 Fehlversuchen), Zertifikatsablauf-Benachrichtigung an.
   - **Push-Monitore** je Job (Typ „Push“), Name = Queue-Name aus `apps/web/src/server/jobs.ts` (`QUEUES`), Intervall = Takt + Puffer:

     | Job (`queue-name`) | Takt | Intervall im Monitor |
     |---|---|---|
     | `license-check-tick` | alle 30 min | 40 min |
     | `winworker-apply` | alle 15 min (plus nach jedem Import) | 20 min |
     | `reports-tick` | alle 15 min (plus nach jeder Meldung) | 20 min |
     | `announcements-tick` | alle 15 min (plus nach jedem Aushang) | 20 min |
     | `quiet-hours-release` | alle 15 min | 20 min |
     | `reminders-tick` | alle 5 min | 10 min |
     | `training-tick` | alle 30 min (plus nach Zuweisung und Antwort) | 40 min |
     | `cleanup-daily` | täglich 03:15 | 25 h |

     Uptime Kuma zeigt je Monitor die Push-URL (`https://<MONITOR_DOMAIN>/api/push/<token>?status=up&msg=OK&ping=`).
8. **App-Server verbinden** (dort, nicht auf dem Monitoring-Server):
   - `infra/app.env`: `JOB_PING_URLS=license-check-tick=https://…,winworker-apply=https://…,reports-tick=https://…,announcements-tick=https://…,quiet-hours-release=https://…,reminders-tick=https://…,training-tick=https://…,cleanup-daily=https://…` (die acht Push-URLs).
   - `infra/.env`: `ALERT_WEBHOOK_URL=https://<NTFY_DOMAIN>/malerhub-alarm?auth=<wert>` mit `<wert>` aus `printf 'Bearer %s' 'tk_…' | base64 -w0 | tr '+/' '-_' | tr -d '='` (Token des Kontos `melder`). Gilt für Job- und Backup-Alarme.
   - Deployen (`infra/scripts/deploy.sh`). Prüfen: Test-Alarm `curl -fsS -H 'Content-Type: text/plain' --data 'MalerHub: Test' "$ALERT_WEBHOOK_URL"` kommt auf dem Handy an; nach dem nächsten Lauf werden die Push-Monitore grün; `docker compose logs web | grep "Jobs:"` zeigt keine Warnung zu `JOB_PING_URLS`.
   - Auf dem Monitoring-Server denselben Wert als `ALERT_WEBHOOK_URL` in `infra/monitoring/.env` eintragen: Seine Plattenwarnung kommt so ab 80 %, solange ntfy noch läuft. Prüfen: `sudo systemctl start malerhub-alert@test`, danach `check.sh`.
9. **Backup:** `infra/monitoring/backup.sh` stoppt Uptime Kuma und ntfy kurz, sichert beide SQLite-Volumes als `tar.gz` nach `/var/backups/malerhub-monitoring` (nur root lesbar, 14 Tage) und startet sie wieder. Täglich per root-Crontab, außerhalb der Job-Zeiten: `40 4 * * * /opt/malerhub/infra/monitoring/backup.sh >/dev/null`. Gelegentlich das neueste Archiv per `scp` auf einen Admin-Rechner holen (enthält Tokens, verschlüsselt ablegen). Wiederherstellen: `docker compose down && docker volume rm malerhub-monitoring_kuma_data malerhub-monitoring_ntfy_data`, dann `docker compose run --rm -T --no-deps --entrypoint tar uptime-kuma -xzf - -C /app/data < kuma-….tar.gz` und `docker compose run --rm -T --no-deps --entrypoint tar ntfy -xzf - -C /var/lib/ntfy < ntfy-….tar.gz`, danach `docker compose up -d`. Die Tang-Schlüssel (`/var/lib/tang`) werden bewusst nicht gesichert, sie lassen sich ersetzen ([Verschlüsselter Speicher](#verschlüsselter-speicher)). Geht beides verloren: Server neu aufsetzen, Monitore neu anlegen und die neuen URLs auf dem App-Server eintragen (Schritt 7 und 8).

**Datenschutz:** Monitore und Alarme enthalten keine Personendaten: Monitor-Namen nur Job- oder Dienstnamen, keine Betriebsnamen, keine Status-Seite öffentlich. Die App schickt nur Job-Name, Zeitpunkt und Anzahlen (siehe oben). Caddy schreibt keine Zugriffslogs. Tokens (Push-URLs, ntfy) gehören nicht in Tickets oder Chats; bei Verdacht im Monitor bzw. mit `ntfy token remove` neu erzeugen und `app.env`/`.env` anpassen.

**Reaktion bei Alarm:** siehe „Reaktion auf Alarme“ oben. Meldet Uptime Kuma alle Monitore gleichzeitig rot, zuerst den Monitoring-Server prüfen (`docker compose ps`, ausgehendes Netz).

## Betreiber-Befehle

Lokal aus dem Repo (`.env` erspart die `MIGRATION_DATABASE_URL=…`-Präfixe); auf dem Server über `infra/scripts/tool.sh` (siehe „Server einrichten“). Diese Befehle gehören zur Deploy-Oberfläche ([AGENTS.md](../AGENTS.md#codequalität)).

| Zweck | Befehl |
|---|---|
| Einladungslink (Betreiber, z. B. erster Admin) | `MIGRATION_DATABASE_URL=… APP_URL=… pnpm auth:invite --tenant <slug> --email <mail>` bzw. `--new-admin "Name"` |
| VAPID-Schlüssel für Web Push (optional) | `pnpm --filter @malerhub/web exec web-push generate-vapid-keys` |
| Import-API-Schlüssel (Betreiber) | `MIGRATION_DATABASE_URL=… pnpm db:import-key --tenant <slug> --create "Büro"` (`--list`, `--revoke <präfix>`) |
| Modul für Betrieb ein-/ausschalten | `MIGRATION_DATABASE_URL=… pnpm db:module --tenant <slug> --enable license-check` (`--disable <id>`, `--list`) |
| Microsoft-Anmeldung für Betrieb einrichten | `ENTRA_CLIENT_SECRET=… MIGRATION_DATABASE_URL=… pnpm auth:entra --tenant <slug> --directory-id <uuid> --client-id <id>` (`--disable` schaltet ab) |
| Betreiber-Konto (Betreiber-Oberfläche) | `MIGRATION_DATABASE_URL=… OPERATOR_URL=… pnpm auth:operator --new "Name"` (`--invite <id>`, `--disable <id>`, `--list`) |
| Infra-Smoke-Test (Docker: Stack, Backup, Restore) | `infra/test/smoke.sh` |
| Deployment von `main` (auf dem Server) | `sudo malerhub-release [ordner]`, siehe „Deployment“ |
| Deployment eines bestimmten Stands (Staging, Notfall) | `infra/scripts/deploy.sh <commit>` |
| Adressen einer Instanz (auf dem Server) | `infra/proxy/proxy.sh up\|add\|remove\|list`, siehe „Server einrichten“ |

## Lokal testen

`infra/test/smoke.sh` baut alle Images und startet den Stack mit einer S3-Attrappe (versitygw, eigene TLS-CA). Geprüft werden Rollen/RLS, Betreiber-Skripte, Einladung, Import-API, HTTPS/HSTS/CSP, WAL-Archiv, Full-Backup, `pg_dump`, Restore-Test mit PITR dass der Restore-Test einen fehlenden Dump als Fehler meldet und dass Instanzen unabhängig sind: Staging allein starten, Produktion ergänzen, Staging entfernen, Demo ergänzen, dabei bleibt die Produktion durchgehend erreichbar. Läuft in CI (Workflow „Infra“); dort liegen die Build-Schichten im GitHub-Actions-Cache (`infra/test/compose.ci.yaml`).

`infra/test/storage-vm.sh` prüft Härtung, Tang und verschlüsselten Speicher in zwei virtuellen Maschinen (Workflow „Server-Speicher“): Erstlauf, zweiter Lauf, Neustart mit und ohne Tang, Absage des Neustarts, Notfall-Passwort, Header-Sicherung, Schlüsselwechsel und dass im Abbild der Platte kein Klartext steht.

## Offen / später

- Migrations-Job: brach lokal 2-mal in den ersten ~15 Smoke-Läufen mit einem Verbindungsfehler von postgres.js ab, danach in 37 Läufen nicht mehr (Ursache nicht belegt). `deploy.sh` versucht es einmal neu (Migrationen sind transaktional); der Smoke-Test nicht und protokolliert Verbindungen (`log_connections`), damit ein erneuter Fall in CI auswertbar ist.
- Deployment per Knopf in der Betreiber-Oberfläche ([ADR 0038](adr/0038-deployment-vom-server-aus.md)).
- Images in der CI bauen und aus einer Registry holen, falls der Bau auf dem Server stört.
- HSTS `preload` erst, wenn alle Subdomains dauerhaft HTTPS haben (schwer rückgängig zu machen).
