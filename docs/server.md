# Einfacher Server

Produktion, Staging, HTTPS und Backup auf einem Server, bedient mit einem Befehl: `malerhub`. Alles liegt in [`server/`](../server). Warum so: [ADR 0039](adr/0039-einfacher-server.md).

> **Stand:** in Erprobung. Auf einem echten Server noch nicht gelaufen, deshalb zunächst nur mit Demo-Daten. Der bisherige Weg ([operations.md](operations.md), `infra/`) bleibt daneben bestehen. Beide nie auf demselben Server einrichten.

```
Internet ─443─> caddy ─┬─ app.<domain>, provider.<domain>, eigene Adressen der Betriebe ──> web ──> db
                       └─ staging.<domain>, provider-staging.<domain> ──> web-staging ──> db-staging
                                                            backup ──(stündlich, verschlüsselt)──> S3-Speicher
```

## Einrichten

1. **Server bestellen:** Standort Deutschland, aktuelles Ubuntu LTS, **x86**, 4 vCPU und 8 GB RAM (er baut die App selbst). AV-Vertrag abschließen, Konto mit 2FA schützen. Bietet der Hoster Datenträger-Verschlüsselung an, einschalten (sonst siehe [Noch offen](#noch-offen)). Snapshots und Zusatz-Backups abschalten. Bei der Bestellung den eigenen SSH-Schlüssel auswählen (Pflicht) und [`server/cloud-init.yaml`](../server/cloud-init.yaml) einfügen. Hat der Hoster eine Firewall, dort zusätzlich nur 22, 80 und 443 öffnen, für IPv4 und IPv6. SSH am besten nur für die eigene Adresse, falls sie fest ist.
2. **DNS:** `*.<domain>` als A-Eintrag auf die IPv4-Adresse, falls vorhanden als AAAA-Eintrag auf die IPv6-Adresse.
3. **Backup-Speicher:** S3-Bucket bei einem anderen Anbieter in Deutschland, mit AV-Vertrag. Versionierung einschalten, alte Versionen nach 7 Tagen löschen lassen, dem Zugang das Recht zum Löschen von Versionen (`DeleteObjectVersion`) nicht geben.
4. **Alarm:** Prüfung bei einem Dienst für Cron-Überwachung anlegen (Takt 1 Stunde, Karenz 1 Stunde). Sie bekommt nur „gelungen“ oder „gescheitert“. Am besten im Format von Healthchecks, dann kommt ein Fehler sofort an (Adresse mit `/fail` am Ende). Push-Adressen von Uptime Kuma gehen auch, dort löst erst das Ausbleiben den Alarm aus. Dazu eine Überwachung für `https://app.<domain>/api/health`.
5. **Starten,** als root auf dem Server (`ssh root@<adresse>`, bei anderem Benutzer vorher `sudo -i`):
   ```bash
   cloud-init status --wait      # wartet, bis Docker und der Code da sind
   malerhub start                # fragt nach der Domain
   nano /opt/malerhub/server/.env   # die vier BACKUP_-Werte eintragen
   malerhub start                # zeigt am Ende den Anmeldelink für den Provider
   ```
6. **`/opt/malerhub/server/.env` im Passwort-Manager sichern**, auch nach jeder späteren Änderung. Ohne diese Datei ist kein Backup lesbar.
7. **Provider anmelden:** den Link aus dem letzten `malerhub start` am Handy öffnen und den Passkey anlegen. Dort den ersten Betrieb und dessen Admin anlegen. Der Link gilt einmal und 24 Stunden. Jeder weitere `malerhub start` ersetzt ihn, solange noch niemand angemeldet ist.
8. **Backup prüfen:** `malerhub backup` muss mit „Probe-Wiederherstellung erfolgreich“ enden. Vor dem ersten Betrieb gibt es nichts zu sichern.
9. **Staging nutzen:** `malerhub demo` lädt Demo-Daten, `malerhub link staging` zeigt den Anmeldelink für `provider-staging.<domain>`. Dort beim Demo-Betrieb einen Einladungslink für einen Admin erzeugen.

### Privates Repo

Der Server braucht einen Deploy-Key und in der `.env` ein `GITHUB_TOKEN` mit dem Recht „Actions: read“. Auf dem Server `ssh-keygen -t ed25519 -N ''` ausführen (ohne Passphrase, `update` kann keine abfragen) und `~/.ssh/id_ed25519.pub` im Repo als Deploy-Key eintragen (nur lesen). Dann:

- **Server läuft schon:** `cd /opt/malerhub && git remote set-url origin git@github.com:<besitzer>/<repo>.git && git fetch`. Die Rückfrage zum Fingerabdruck von GitHub einmal bestätigen ([Vergleichswerte](https://docs.github.com/de/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)).
- **Neuer Server:** Der Klon aus `cloud-init.yaml` scheitert dann. Von Hand: `git clone git@github.com:<besitzer>/<repo>.git /opt/malerhub`, danach weiter mit Schritt 5.

### Vor dem Merge auf einem Testserver ausprobieren

Der Ordner `server/` fehlt auf `main`, solange der Branch nicht gemergt ist. In `cloud-init.yaml` dann `git clone -b <branch> …` verwenden und auf dem Server mit `malerhub update <branch>` aktualisieren. Das betrifft nur Staging, `release` lehnt Stände außerhalb von `main` ab. Der erste `malerhub start` nimmt für beide Instanzen den ausgecheckten Stand.

## Alltag

| Zweck | Befehl |
|---|---|
| Neuen Stand von `main` auf Staging bringen | `malerhub update` |
| Den Stand von Staging in die Produktion übernehmen | `malerhub release` |
| Letzte Freigabe zurücknehmen, ohne die Datenbank | `malerhub rollback` |
| `.env` geändert | `malerhub start` |
| Jetzt sichern und Wiederherstellung proben | `malerhub backup` |
| Backups auflisten, eines zurückspielen | `malerhub backups`, `malerhub restore [id]` |
| Provider-Handy verloren (sperrt das alte) | `malerhub link`, für Staging `malerhub link staging` |
| Demo-Daten in Staging | `malerhub demo` |
| Provider-Skripte für die Produktion ([Übersicht](operations.md#provider-befehle)) | `malerhub tool invite\|entra\|import-key\|module\|provider …` |
| Protokolle | `cd /opt/malerhub/server && docker compose logs web` |

- `update` baut nur, wenn die Workflows „CI“ und „Server“ für genau diesen Commit grün sind. `release` prüft das noch einmal. Fällt nur diese Abfrage aus: `SKIP_CI=1 malerhub update` bzw. `release`.
- `release` sichert vorher. Ohne Backup gibt es keine Freigabe. Die App ist dabei etwa eine Sekunde nicht erreichbar.
- Änderungen an den Dateien in `server/` gehören zum Stand: `update` nutzt sie nur für Staging, für Produktion, Caddy und Backup gelten sie erst mit `release`. Dateien dort nicht von Hand ändern, außer `.env`.
- `update`, `release`, `rollback`, `restore` und `maintenance` laufen weiter, wenn die SSH-Verbindung abbricht. Ausgabe: `/opt/malerhub/server/.last-<befehl>.log`. Bei allen anderen, auch `start`: den Befehl noch einmal aufrufen.
- Sonntags um 02:30 aktualisiert `malerhub maintenance` Caddy, Postgres (nur kleine Versionen) und das Backup-Werkzeug. Das Betriebssystem aktualisiert sich selbst und startet nur bei Bedarf um 22:00 neu.

## Wenn etwas schiefgeht

| Fall | Was passiert | Was tun |
|---|---|---|
| Neuer Stand startet nicht | Der alte läuft wieder | Fehler beheben, neu mergen, `malerhub update` |
| Fehler fällt erst später auf | – | `malerhub rollback` |
| Alter Stand läuft, zeigt aber Fehler | Eine Migration hat die Datenbank schon geändert | Das Backup von direkt vor der Freigabe: `malerhub restore <id>`. Die ID nennt `release` am Ende. Eingaben seitdem gehen verloren. |
| Daten beschädigt oder gelöscht | Der Schaden kann schon im neuesten Backup stecken, weil stündlich gesichert wird | `malerhub backups`, dann eines von vor dem Schaden: `malerhub restore <id>` |
| Server mitten in einem Befehl neu gestartet | App oder Backup können stehen | `malerhub start`, dann den Befehl wiederholen |
| Backup scheitert | Alarm, neuer Versuch alle 5 Minuten, keine Freigabe möglich | `docker compose logs backup`: meist Zugang oder voller Speicher |
| Server verloren | – | Neuen Server wie oben einrichten, vor `malerhub start` die gesicherte `.env` nach `/opt/malerhub/server/.env` legen (`chmod 600`), DNS ändern, `malerhub start`, dann `malerhub restore`. Fotos sind nicht im Backup. |

Nach dem Zurückspielen laufen die Lösch-Jobs der App von selbst wieder ([backup.md](backup.md#aufbewahrung-und-löschfristen-dsgvo)).

## Absicherung

| Was | Wie |
|---|---|
| SSH | nur mit Schlüssel, `root` nie mit Passwort, höchstens 3 Versuche je Verbindung |
| fail2ban | 5 Fehlversuche in 10 Minuten: eine Stunde gesperrt, bei Wiederholung länger. Gesperrte ansehen: `fail2ban-client status sshd`, freigeben: `fail2ban-client unban <adresse>` |
| Firewall | nftables auf dem Server, für IPv4 und IPv6: von außen nur 22, 80 und 443. Gilt auch für Ports, die Docker versehentlich veröffentlicht (an `ufw` gingen sie vorbei). Regeln ansehen: `nft list table inet malerhub` |
| Datenbanken | kein Port nach außen, eigene interne Netze |
| Updates | Sicherheitsupdates täglich ab 21:00 von selbst, Neustart nur bei Bedarf um 22:00. Caddy, Postgres und Backup wöchentlich |
| Betriebssystem | Kernel-Einstellungen gegen Umleitungen und Auslesen von Kernel-Daten, 4 GB Auslagerungsdatei |
| Platte zu 80 % voll | Alarm über die Backup-Adresse, Grund in `docker compose logs backup` |
| Container | ohne Sonderrechte, App-Dateisystem schreibgeschützt, Staging erreicht die Produktion nicht |
| Anmeldung an der App | Passkeys und Begrenzung der Versuche in der App selbst ([security.md](security.md)), deshalb dort kein fail2ban nötig |

SSH, fail2ban, Firewall, Kernel-Einstellungen und Update-Zeiten richtet [`server/cloud-init.yaml`](../server/cloud-init.yaml) beim ersten Start ein. Es läuft nur dann. Spätere Änderungen daran kommen nicht von selbst auf einen laufenden Server.

## Aufbewahrung

Backups: 48 Stunden lang jedes, danach 30 Tage lang eines je Tag. Mit 7 Tagen für alte Versionen im Bucket sind gelöschte Daten nach höchstens rund 37 Tagen weg, solange Backups laufen.

## Test

`server/test-host.sh` prüft SSH, fail2ban, Protokolle und Firewall aus `cloud-init.yaml` in einem Ubuntu-Container. `server/test.sh` spielt alles mit Docker durch, auch kaputte Stände, gescheiterte Backups und die Wiederherstellung. Beide laufen in CI (Workflow „Server“), nie auf einem echten Server starten.

## Noch offen

- Einmal auf einem echten Server durchspielen: cloud-init, echte Zertifikate, IPv6, Neustart.
- **Speicher verschlüsseln, wenn der Hoster es nicht anbietet.** Nötig vor den ersten echten Daten, die Lösung ist noch nicht entschieden.
- Führerscheinfotos verschlüsseln (Issue #125), Pflicht vor den ersten echten Fotos.
- Danach `security.md`, `privacy.md`, `backup.md`, `operations.md` und den Skill `release-check` umstellen und `infra/` nach Rückfrage entfernen.
