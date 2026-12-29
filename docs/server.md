# Einfacher Server

Produktion, Staging, HTTPS und Backup auf einem Server, bedient mit einem Befehl: `malerhub`. Alles liegt in [`server/`](../server). Warum so: [ADR 0039](adr/0039-einfacher-server.md).

> **Stand:** in Erprobung. Auf einem echten Server noch nicht gelaufen, deshalb zunächst nur mit Demo-Daten. Der bisherige Weg ([operations.md](operations.md), `infra/`) bleibt daneben bestehen. Beide nie auf demselben Server einrichten.

```
Internet ─443─> caddy ─┬─ app.<domain>, betreiber.<domain>, eigene Adressen der Betriebe ──> web ──> db
                       └─ staging.<domain>, betreiber-staging.<domain> ──> web-staging ──> db-staging
                                                            backup ──(stündlich, verschlüsselt)──> S3-Speicher
```

## Einrichten

1. **Server bestellen:** Standort Deutschland, aktuelles Ubuntu LTS, **x86**, 4 vCPU und 8 GB RAM (er baut die App selbst). AV-Vertrag abschließen, Konto mit 2FA schützen. Datenträger-Verschlüsselung des Hosters einschalten, Snapshots und Zusatz-Backups abschalten. Bei der Bestellung den eigenen SSH-Schlüssel auswählen (Pflicht) und [`server/cloud-init.yaml`](../server/cloud-init.yaml) einfügen. In der Firewall des Hosters nur 22, 80 und 443 öffnen, für IPv4 und IPv6.
2. **DNS:** `*.<domain>` als A-Eintrag auf die IPv4-Adresse, falls vorhanden als AAAA-Eintrag auf die IPv6-Adresse.
3. **Backup-Speicher:** S3-Bucket bei einem anderen Anbieter in Deutschland, mit AV-Vertrag. Versionierung einschalten, alte Versionen nach 7 Tagen löschen lassen, dem Zugang das Recht zum Löschen von Versionen (`DeleteObjectVersion`) nicht geben.
4. **Alarm:** Prüfung bei einem Dienst für Cron-Überwachung anlegen (Takt 1 Stunde, Karenz 1 Stunde). Sie bekommt nur „gelungen“ oder „gescheitert“. Am besten im Format von Healthchecks, dann kommt ein Fehler sofort an (Adresse mit `/fail` am Ende). Push-Adressen von Uptime Kuma gehen auch, dort löst erst das Ausbleiben den Alarm aus. Dazu eine Überwachung für `https://app.<domain>/api/health`.
5. **Starten,** als root auf dem Server (`ssh root@<adresse>`, bei anderem Benutzer vorher `sudo -i`):
   ```bash
   cloud-init status --wait      # wartet, bis Docker und der Code da sind
   malerhub start                # fragt nach der Domain
   nano /opt/malerhub/server/.env   # die vier BACKUP_-Werte eintragen
   malerhub start                # zeigt am Ende den Anmeldelink für den Betreiber
   ```
6. **`/opt/malerhub/server/.env` im Passwort-Manager sichern**, auch nach jeder späteren Änderung. Ohne diese Datei ist kein Backup lesbar.
7. **Betreiber anmelden:** den Link aus dem letzten `malerhub start` am Handy öffnen und den Passkey anlegen. Dort den ersten Betrieb und dessen Admin anlegen. Der Link gilt einmal und 24 Stunden. Jeder weitere `malerhub start` ersetzt ihn, solange noch niemand angemeldet ist.
8. **Backup prüfen:** `malerhub backup` muss mit „Probe-Wiederherstellung erfolgreich“ enden. Vor dem ersten Betrieb gibt es nichts zu sichern.
9. **Staging nutzen:** `malerhub demo` lädt Demo-Daten, `malerhub link staging` zeigt den Anmeldelink für `betreiber-staging.<domain>`. Dort beim Demo-Betrieb einen Einladungslink für einen Admin erzeugen.

### Privates Repo

Der Server braucht einen Deploy-Key und in der `.env` ein `GITHUB_TOKEN` mit dem Recht „Actions: read“. Auf dem Server `ssh-keygen -t ed25519 -N ''` ausführen (ohne Passphrase, `update` kann keine abfragen) und `~/.ssh/id_ed25519.pub` im Repo als Deploy-Key eintragen (nur lesen). Dann:

- **Server läuft schon:** `cd /opt/malerhub && git remote set-url origin git@github.com:<besitzer>/<repo>.git && git fetch`. Die Rückfrage zum Fingerabdruck von GitHub einmal bestätigen ([Vergleichswerte](https://docs.github.com/de/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)).
- **Neuer Server:** Der Klon aus `cloud-init.yaml` scheitert dann. Von Hand: `git clone git@github.com:<besitzer>/<repo>.git /opt/malerhub`, danach weiter mit Schritt 5.

### Vor dem Merge auf einem Testserver ausprobieren

Der Ordner `server/` fehlt auf `main`, solange der Branch nicht gemergt ist. In `cloud-init.yaml` dann `git clone -b <branch> …` verwenden und auf dem Server mit `malerhub update <branch>` aktualisieren. Das betrifft nur Staging, `freigeben` lehnt Stände außerhalb von `main` ab. Der erste `malerhub start` nimmt für beide Instanzen den ausgecheckten Stand.

## Alltag

| Zweck | Befehl |
|---|---|
| Neuen Stand von `main` auf Staging bringen | `malerhub update` |
| Den Stand von Staging in die Produktion übernehmen | `malerhub freigeben` |
| Letzte Freigabe zurücknehmen, ohne die Datenbank | `malerhub rueckgaengig` |
| `.env` geändert | `malerhub start` |
| Jetzt sichern und Wiederherstellung proben | `malerhub backup` |
| Backups auflisten, eines zurückspielen | `malerhub backups`, `malerhub zurueck [id]` |
| Betreiber-Handy verloren (sperrt das alte) | `malerhub link`, für Staging `malerhub link staging` |
| Demo-Daten in Staging | `malerhub demo` |
| Betreiber-Skripte für die Produktion ([Übersicht](operations.md#betreiber-befehle)) | `malerhub tool invite\|entra\|import-key\|module\|operator …` |
| Protokolle | `cd /opt/malerhub/server && docker compose logs web` |

- `update` baut nur, wenn die Workflows „CI“ und „Server“ für genau diesen Commit grün sind. `freigeben` prüft das noch einmal. Fällt nur diese Abfrage aus: `OHNE_CI=1 malerhub update` bzw. `freigeben`.
- `freigeben` sichert vorher. Ohne Backup gibt es keine Freigabe. Die App ist dabei etwa eine Sekunde nicht erreichbar.
- Änderungen an den Dateien in `server/` gehören zum Stand: `update` nutzt sie nur für Staging, für Produktion, Caddy und Backup gelten sie erst mit `freigeben`. Dateien dort nicht von Hand ändern, außer `.env`.
- `update`, `freigeben`, `rueckgaengig`, `zurueck` und `wartung` laufen weiter, wenn die SSH-Verbindung abbricht. Ausgabe: `/opt/malerhub/server/.last-<befehl>.log`. Bei allen anderen, auch `start`: den Befehl noch einmal aufrufen.
- Sonntags um 02:30 aktualisiert `malerhub wartung` Caddy, Postgres (nur kleine Versionen) und das Backup-Werkzeug. Das Betriebssystem aktualisiert sich selbst und startet nur bei Bedarf um 22:00 neu.

## Wenn etwas schiefgeht

| Fall | Was passiert | Was tun |
|---|---|---|
| Neuer Stand startet nicht | Der alte läuft wieder | Fehler beheben, neu mergen, `malerhub update` |
| Fehler fällt erst später auf | – | `malerhub rueckgaengig` |
| Alter Stand läuft, zeigt aber Fehler | Eine Migration hat die Datenbank schon geändert | Das Backup von direkt vor der Freigabe: `malerhub zurueck <id>`. Die ID nennt `freigeben` am Ende. Eingaben seitdem gehen verloren. |
| Daten beschädigt oder gelöscht | Der Schaden kann schon im neuesten Backup stecken, weil stündlich gesichert wird | `malerhub backups`, dann eines von vor dem Schaden: `malerhub zurueck <id>` |
| Server mitten in einem Befehl neu gestartet | App oder Backup können stehen | `malerhub start`, dann den Befehl wiederholen |
| Backup scheitert | Alarm, neuer Versuch alle 5 Minuten, keine Freigabe möglich | `docker compose logs backup`: meist Zugang oder voller Speicher |
| Server verloren | – | Neuen Server wie oben einrichten, vor `malerhub start` die gesicherte `.env` nach `/opt/malerhub/server/.env` legen (`chmod 600`), DNS ändern, `malerhub start`, dann `malerhub zurueck`. Fotos sind nicht im Backup. |

Nach dem Zurückspielen laufen die Lösch-Jobs der App von selbst wieder ([backup.md](backup.md#aufbewahrung-und-löschfristen-dsgvo)).

## Aufbewahrung

Backups: 48 Stunden lang jedes, danach 30 Tage lang eines je Tag. Mit 7 Tagen für alte Versionen im Bucket sind gelöschte Daten nach höchstens rund 37 Tagen weg, solange Backups laufen.

## Test

`server/test.sh` spielt alles mit Docker durch, auch kaputte Stände, gescheiterte Backups und die Wiederherstellung. Läuft in CI (Workflow „Server“). Nie auf einem echten Server starten.

## Noch offen

- Einmal auf einem echten Server durchspielen: cloud-init, echte Zertifikate, IPv6, Neustart.
- Führerscheinfotos verschlüsseln (Issue #125), Pflicht vor den ersten echten Fotos.
- Danach `security.md`, `privacy.md`, `backup.md`, `operations.md` und den Skill `release-check` umstellen und `infra/` nach Rückfrage entfernen.
