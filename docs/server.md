# Einfacher Server

Jede Instanz von MalerHub ist ein Ordner mit einer `compose.yaml` und einer `.env`, gestartet mit `docker compose up -d`. Produktion, Staging und ein einzelner Branch unterscheiden sich nur in der `.env`. Davor läuft einmal je Server Caddy als eigener Stack. Zuerst den Server selbst installieren: [server-installation.md](server-installation.md). Warum so: [ADR 0041](adr/0041-instanz-je-compose-datei.md).

> **Stand:** in Erprobung, deshalb zunächst nur mit Demo-Daten. Der bisherige Weg ([operations.md](operations.md), `infra/`) bleibt daneben bestehen. Beide nie auf demselben Server einrichten.

```
/opt/malerhub                    Code (Git), daraus wird gebaut
  server/proxy/compose.yaml      Caddy, findet die Instanzen über ihre Labels
/srv/malerhub
  app/        compose.yaml .env  Produktion   app.<domain>, provider.<domain>, eigene Adressen der Betriebe
  staging/    compose.yaml .env  Staging      staging.<domain>, provider-staging.<domain>
  feature-x/  compose.yaml .env  ein Branch   feature-x.<domain>, provider-feature-x.<domain>
```

Die `compose.yaml` ist überall dieselbe Datei ([Inhalt](../server/compose.yaml)). Eigene Anpassungen gehören in eine `compose.override.yaml` daneben. Was in der `.env` steht, erklärt die [Vorlage](../server/.env.example).

**Keine Ordner unter `/srv/malerhub` kopieren,** auch nicht als Sicherung. Startet eine Kopie mit denselben Adressen, bekommt sie Besucher der Produktion. Neue Instanzen immer mit `malerhub new` anlegen.

## MalerHub installieren

**Voraussetzung:** ein fertig installierter Server nach [server-installation.md](server-installation.md): sauberes Ubuntu, abgesichert, verschlüsselt, mit Docker und dem Code unter `/opt/malerhub`.

1. **DNS:** `*.<domain>` als A-Eintrag auf die IPv4-Adresse, falls vorhanden als AAAA-Eintrag auf die IPv6-Adresse. Damit ist jede weitere Instanz sofort erreichbar.
2. **Backup-Speicher:** S3-Bucket bei einem anderen Anbieter in Deutschland, mit AV-Vertrag. Versionierung einschalten, alte Versionen nach 7 Tagen löschen lassen, dem Zugang das Recht zum Löschen von Versionen (`DeleteObjectVersion`) nicht geben.
3. **Alarm:** Prüfung bei einem Dienst für Cron-Überwachung anlegen (Takt 1 Stunde, Karenz 1 Stunde). Sie bekommt nur „gelungen“ oder „gescheitert“. Am besten im Format von Healthchecks, dann kommt ein Fehler sofort an (Adresse mit `/fail` am Ende). Push-Adressen von Uptime Kuma gehen auch, dort löst erst das Ausbleiben den Alarm aus. Dazu eine Überwachung für `https://app.<domain>/api/health`.
4. **Instanzen anlegen,** als root auf dem Server (bei anderem Benutzer vorher `sudo -i`). Der erste Aufruf baut die App, das dauert einige Minuten:
   ```bash
   malerhub new app.<domain> --production
   malerhub new staging.<domain>
   ```
   Beide zeigen am Ende den Anmeldelink für den Provider.
5. **Backup eintragen:**
   ```bash
   cd /srv/malerhub/app
   nano .env                  # die vier leeren BACKUP_-Werte
   docker compose up -d
   ```
6. **`/srv/malerhub/app/.env` im Passwort-Manager sichern**, auch nach jeder späteren Änderung. Ohne diese Datei ist kein Backup lesbar.
7. **Provider anmelden:** den Link am Handy öffnen und den Passkey anlegen. Dort den ersten Betrieb und dessen Admin anlegen. Der Link gilt einmal und 24 Stunden. Neuer Link: `docker compose run --rm setup invite`.
8. **Backup prüfen:** `docker compose exec backup backup.sh now`, danach muss `docker compose exec backup backup.sh test` „Probe-Wiederherstellung erfolgreich“ melden. Vor dem ersten Betrieb gibt es nichts zu sichern.
9. **Demo-Daten in Staging:** `cd /srv/malerhub/staging && docker compose run --rm demo`. Danach in der Provider-Oberfläche beim Demo-Betrieb einen Einladungslink für einen Admin erzeugen.

### Umzug vom alten Aufbau

Nur für Server, die noch mit `malerhub start` eingerichtet wurden (ein gemeinsamer Stack, `/opt/malerhub/server/.env`). Neu installieren ist nicht nötig, die Verschlüsselung bleibt, wie sie ist. Das Skript baut zuerst den neuen Stand und hält dann den alten Aufbau an, die App ist ein paar Minuten nicht erreichbar:

```bash
cd /opt/malerhub
git fetch origin && git checkout --detach origin/main     # vor dem Merge: origin/<branch>
server/migrate-old-layout.sh
```

Es übernimmt Passwörter, Schlüssel, Datenbanken, Fotos und Zertifikate von Produktion und Staging. Anmeldungen, Passkeys und Push laufen weiter. Ein Backup allein reicht dafür nicht: Darin fehlen Staging und alle Fotos. Die alten Volumes bleiben liegen, bis du sie löschst, den Befehl nennt das Skript am Ende.

**Zurück zum alten Aufbau,** falls etwas nicht stimmt: in beiden Ordnern unter `/srv/malerhub` und in `server/proxy` jeweils `docker compose --profile backup down`, dann `git checkout --detach <alter commit>` und `malerhub start`. Den alten Commit vorher mit `git rev-parse HEAD` notieren. Was in der Zwischenzeit eingegeben wurde, fehlt dort, und die Backups im Speicher heißen dann schon wie im neuen Aufbau.

## Neuen Stand ausliefern

```bash
malerhub deploy staging          # main auf Staging bringen
malerhub deploy app staging      # nach dem Prüfen: genau diesen Stand in die Produktion
```

- **Produktion:** nimmt nur Stände aus `main`, für die der Workflow „CI“ grün ist, und sichert vorher. Ohne Backup kein neuer Stand. Startet er nicht, läuft wieder der alte. Fällt nur die Abfrage bei GitHub aus: `SKIP_CI=1 malerhub deploy app staging`.
- **Solange `server/` noch nicht auf `main` ist:** `malerhub deploy staging <branch>`. Die Produktion lässt sich erst nach dem Merge aktualisieren.
- **Zurück zum vorherigen Stand:** derselbe Befehl mit dem alten Commit, `malerhub deploy app <commit>`. `deploy` nennt ihn am Ende, er steht auch als `MALERHUB_PREVIOUS` in der `.env`. Sein Image bleibt liegen, deshalb dauert das nur Sekunden und geht auch, wenn GitHub oder der Backup-Speicher ausfällt. Die Datenbank bleibt, wie sie ist.
- **Ein Branch:** `malerhub deploy staging feature/x`, oder mit eigener Instanz:
  ```bash
  malerhub new feature-x.<domain> feature/x
  malerhub deploy feature-x feature/x                                              # nach weiteren Commits
  cd /srv/malerhub/feature-x && docker compose down -v && rm -r /srv/malerhub/feature-x   # weg damit, samt Daten
  ```
- **Ohne den Befehl:** `malerhub build feature/x` baut das Image `malerhub:feature-x`. In der `.env` `MALERHUB_VERSION=feature-x` eintragen, dann `docker compose up -d`. Für Testinstanzen gleichwertig. In der Produktion nicht: Scheitert dabei eine Migration, steht die App.
- **Aus einem eigenen Ordner bauen** statt aus Git: siehe [`compose.build.yaml`](../server/compose.build.yaml).

Gebaut wird auf dem Server, nicht bei GitHub. Während des Baus kann die App kurz langsamer sein. Ein eigener GitHub-Runner, der das nach jedem Merge auslöst, ist [vorgesehen](adr/0041-instanz-je-compose-datei.md), aber noch nicht eingerichtet.

## Alltag

In einer Instanz, also nach `cd /srv/malerhub/<instanz>`:

| Zweck | Befehl |
|---|---|
| `.env` geändert, Instanz starten | `docker compose up -d` |
| Protokolle | `docker compose logs web` |
| Jetzt sichern, Wiederherstellung proben, Backups auflisten | `docker compose exec backup backup.sh now`, ebenso `test` und `list` |
| Provider-Handy verloren (sperrt das alte) | `docker compose run --rm setup link` |
| Provider-Skripte ([Übersicht](operations.md#provider-befehle)) | `docker compose run --rm tool create-invite …`, ebenso `configure-entra`, `import-key`, `module`, `operator` |

Von überall:

| Zweck | Befehl |
|---|---|
| Was läuft auf dem Server? | `docker compose ls` |
| Backup zurückspielen | `malerhub restore app [id]` |
| Caddy starten, neu starten, Protokoll | `cd /opt/malerhub/server/proxy`, dann `docker compose up -d`, `docker compose restart caddy`, `docker compose logs caddy` |

- **Push-Nachrichten** brauchen keine Einrichtung: `malerhub new` erzeugt die Schlüssel (`VAPID_…`) je Instanz. Nicht ändern, sonst müssen alle Geräte Push neu einschalten.
- **Dateien unter `/opt/malerhub` nicht von Hand ändern.** Sie wechseln mit `malerhub deploy app` auf den Stand der Produktion, damit ein ungeprüfter Stand nie auf Caddy und den Befehl wirkt.
- `deploy`, `restore` und `maintenance` laufen weiter, wenn die SSH-Verbindung abbricht. Ausgabe: `/srv/malerhub/.last-<befehl>.log`.
- Sonntags um 02:30 aktualisiert `malerhub maintenance` Caddy, Postgres (nur kleine Versionen) und das Backup-Werkzeug aller laufenden Instanzen. Das Betriebssystem aktualisiert sich selbst und startet nur bei Bedarf um 22:00 neu, und nur, wenn der Tang-Server antwortet (`malerhub reboot-if-needed`).

## Wenn etwas schiefgeht

| Fall | Was passiert | Was tun |
|---|---|---|
| Neuer Stand startet nicht | Der alte läuft wieder | Fehler beheben, neu mergen, `malerhub deploy` |
| „Migrationen würden übersprungen“ | Es wurde nichts geändert, der alte Stand läuft | [Reihenfolge der Migrationen](datenbank.md#reihenfolge-der-migrationen). Testinstanz: `docker compose down -v`, dann `malerhub deploy <instanz> <stand>` |
| Fehler fällt erst später auf | – | `malerhub deploy app <alter commit>` |
| Alter Stand läuft, zeigt aber Fehler | Eine Migration hat die Datenbank schon geändert | Das Backup von direkt davor: `malerhub restore app <id>`. Die ID nennt `deploy` am Ende. Eingaben seitdem gehen verloren. |
| Daten beschädigt oder gelöscht | Der Schaden kann schon im neuesten Backup stecken, weil stündlich gesichert wird | Backups auflisten, dann eines von vor dem Schaden: `malerhub restore app <id>` |
| Server mitten in einem Befehl neu gestartet | App oder Backup können stehen | `docker compose up -d` in der Instanz, dann den Befehl wiederholen |
| Backup scheitert | Alarm, neuer Versuch alle 5 Minuten, kein neuer Stand möglich | `docker compose logs backup`: meist Zugang oder voller Speicher |
| Server verloren | – | Neuen Server [installieren](server-installation.md), DNS ändern, die gesicherte `.env` nach `/srv/malerhub/app/.env` legen, dann `malerhub new app.<domain> --production` und `malerhub restore app`. Fotos sind nicht im Backup. |

Nach dem Zurückspielen laufen die Lösch-Jobs der App von selbst wieder ([backup.md](backup.md#aufbewahrung-und-löschfristen-dsgvo)). Ändert sich `MALERHUB_DOMAIN`, sieht das Backup die alten Sicherungen nicht mehr: Sie sind nach Adresse getrennt.

## Absicherung

| Was | Wie |
|---|---|
| SSH | nur mit Schlüssel, `root` nie mit Passwort, höchstens 3 Versuche je Verbindung |
| fail2ban | 5 Fehlversuche in 10 Minuten: eine Stunde gesperrt, bei Wiederholung länger. Gesperrte ansehen: `fail2ban-client status sshd`, freigeben: `fail2ban-client unban <adresse>` |
| Firewall | nftables auf dem Server, für IPv4 und IPv6: von außen nur 22, 80 und 443. Gilt auch für Ports, die Docker versehentlich veröffentlicht (an `ufw` gingen sie vorbei). Regeln ansehen: `nft list table inet malerhub` |
| Datenbanken | kein Port nach außen, eigene interne Netze |
| Updates | Sicherheitsupdates täglich ab 21:00 von selbst, Neustart nur bei Bedarf um 22:00. Caddy, Postgres und Backup wöchentlich |
| Neustart nicht möglich, weil der Tang-Server fehlt | Alarm wie bei voller Platte |
| Verschlüsselung | ganze Platte außer `/boot` mit LUKS, Freigabe über den eigenen Tang-Server ([Anleitung](server-installation.md#3-ganze-platte-verschlüsseln)). Schützt ausgebaute Platten, Snapshots und Kopien beim Hoster, nicht vor Angriffen auf den laufenden Server |
| Betriebssystem | Kernel-Einstellungen gegen Umleitungen und Auslesen von Kernel-Daten, 4 GB Auslagerungsdatei |
| Platte zu 80 % voll | Alarm über die Backup-Adresse, Grund in `docker compose logs backup` der Produktion |
| Container | ohne Sonderrechte, App-Dateisystem schreibgeschützt. Testinstanzen haben Grenzen für Speicher und Prozessor und erreichen die Produktion nicht |
| Zugriff auf Docker | Caddy sieht über einen Filter nur die Liste der Container und Netze, keine Passwörter, und kann nichts starten |
| Anmeldung an der App | Passkeys und Begrenzung der Versuche in der App selbst ([security.md](security.md)), deshalb dort kein fail2ban nötig |

SSH, fail2ban, Firewall, Kernel-Einstellungen und Update-Zeiten richtet [`server/cloud-init.yaml`](../server/cloud-init.yaml) beim ersten Start ein. Es läuft nur dann. Spätere Änderungen daran kommen nicht von selbst auf einen laufenden Server.

## Aufbewahrung

Backups: 48 Stunden lang jedes, danach 30 Tage lang eines je Tag. Mit 7 Tagen für alte Versionen im Bucket sind gelöschte Daten nach höchstens rund 37 Tagen weg, solange Backups laufen.

## Test

`server/test-host.sh` prüft SSH, fail2ban, Protokolle und Firewall aus `cloud-init.yaml` in einem Ubuntu-Container. `server/test.sh` spielt alles mit Docker durch, auch Branches, kaputte Stände, gescheiterte Backups und die Wiederherstellung. `server/test-encrypt.sh` verschlüsselt virtuelle Maschinen und startet sie mit und ohne Tang-Server (Workflow „Server-Verschlüsselung“). Alle laufen in CI, aber nur bei Änderungen an `server/`. Nie auf einem echten Server starten: Sie löschen Images und Volumes.

## Noch offen

- Einmal auf einem echten Server durchspielen: `malerhub encrypt` mit dem Image und dem Netzwerk des Hosters, IPv6, Neustart.
- Eigener GitHub-Runner, der nach jedem Merge Staging aktualisiert ([ADR 0041](adr/0041-instanz-je-compose-datei.md)).
- Führerscheinfotos verschlüsseln (Issue #125), Pflicht vor den ersten echten Fotos.
- Danach `security.md`, `privacy.md`, `backup.md`, `operations.md` und den Skill `release-check` umstellen und `infra/` nach Rückfrage entfernen.
