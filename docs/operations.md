# Betrieb

Der Weg zum laufenden System, in dieser Reihenfolge:

1. Server installieren, absichern und verschlüsseln: [server-installation.md](server-installation.md)
2. MalerHub installieren, ausliefern, warten, Fehler beheben: [server.md](server.md)

Diese Seite ergänzt, was unabhängig vom Server gilt: Provider-Befehle, eigene Adressen der Betriebe, Überwachung, GitHub. Backups: [backup.md](backup.md). Datenbank-Rollen: [security.md](security.md#datenbank-rollen). Entscheidungen: [ADR 0008](adr/0008-selfhosting.md), [0039](adr/0039-einfacher-server.md), [0040](adr/0040-ganze-platte-verschluesseln.md), [0041](adr/0041-instanz-je-compose-datei.md).

## Provider-Befehle

Diese Befehle gehören zur Deploy-Oberfläche ([AGENTS.md](../AGENTS.md#codequalität)). Das meiste geht auch in der Provider-Oberfläche.

**Auf dem Server,** in der Instanz (`cd /srv/malerhub/app`), jeweils nach `docker compose run --rm tool`:

| Zweck | Befehl |
|---|---|
| Einladungslink, z. B. für den ersten Admin | `create-invite --tenant <slug> --email <mail>`, für eine neue Person `--new-admin "Name"` |
| Import-Schlüssel für den WinWorker-Sync | `import-key --tenant <slug> --create "Büro"` (`--list`, `--revoke <präfix>`) |
| Modul für einen Betrieb ein- und ausschalten | `module --tenant <slug> --enable license-check` (`--disable <id>`, `--list`) |
| Provider-Konto | `operator --new "Name"` (`--invite <id>`, `--disable <id>`, `--list`) |
| Microsoft-Anmeldung für einen Betrieb | `configure-entra --tenant <slug> --directory-id <uuid> --client-id <id>` (`--disable` schaltet ab) |

Das Client-Secret von Microsoft liest `configure-entra` aus der Umgebung. So landet es weder in einer Datei noch im Verlauf der Shell:

```bash
read -rs ENTRA_CLIENT_SECRET && export ENTRA_CLIENT_SECRET     # einfügen, Enter
docker compose run --rm tool configure-entra --tenant <slug> --directory-id <uuid> --client-id <id>
unset ENTRA_CLIENT_SECRET
```

**Lokal** aus dem Repo mit denselben Angaben. Eine `.env` im Hauptordner erspart `MIGRATION_DATABASE_URL=…` davor:

| Server | Lokal |
|---|---|
| `create-invite` | `pnpm auth:invite` |
| `import-key` | `pnpm db:import-key` |
| `module` | `pnpm db:module` |
| `operator` | `pnpm auth:operator` (braucht `OPERATOR_URL`) |
| `configure-entra` | `pnpm auth:entra` |
| – (macht `malerhub new`) | `pnpm --filter @malerhub/web exec web-push generate-vapid-keys` |

Alles andere auf dem Server macht `malerhub`, siehe [server.md](server.md#alltag).

## Eigene Adresse für einen Betrieb einrichten

Betriebe können die App unter einer eigenen Adresse nutzen (z. B. `app.betrieb.de`). Nur der Provider trägt sie ein ([ADR 0022](adr/0022-eigene-domains.md)), und nur in der Produktion.

| Schritt | Wer | Was |
|---|---|---|
| 1 | Provider | Provider-Oberfläche, Betrieb öffnen, Abschnitt „Eigene Adresse“: Adresse eintragen (ohne `https://`). Die Seite zeigt zwei DNS-Einträge. |
| 2 | Betrieb (DNS-Anbieter) | `CNAME <adresse> → <App-Host>` (der angezeigte Host) und `TXT _malerhub-verify.<adresse> = <angezeigter Wert>` anlegen. |
| 3 | Provider | „DNS prüfen und bestätigen“. Erst danach gilt die Adresse. Schlägt die Prüfung fehl, ist der Eintrag noch nicht sichtbar (Wartezeit bis zur TTL abwarten, Schreibweise des TXT-Namens prüfen). |
| 4 | automatisch | Das Zertifikat holt Caddy beim ersten Aufruf der Adresse, nur für bestätigte Adressen. Das kann einige Sekunden dauern. Bei Fehlern: `cd /opt/malerhub/server/proxy && docker compose logs caddy`. |
| 5 | Provider | **Alle Personen des Betriebs brauchen neue Einladungslinks:** Passkeys gelten nur für die Adresse, unter der sie angelegt wurden. Der Admin des Betriebs setzt unter Team im Drei-Punkte-Menü „Zugang zurücksetzen (Handy verloren)“ und verschickt die Links. Den Admin selbst lädt der Provider neu ein (Provider-Oberfläche oder `create-invite`). |
| 6 | Betrieb mit Microsoft-Anmeldung | In der Entra-App-Registrierung die Umleitungs-URI (Web) `https://<adresse>/api/auth/entra/callback` ergänzen. Die Provider-Oberfläche zeigt sie im Abschnitt „Microsoft-Anmeldung“. |

- **Apex-Domain** (`betrieb.de` ohne Subdomain): kein CNAME möglich, stattdessen A/AAAA auf den Server (oder eine Subdomain wie `app.betrieb.de` nehmen).
- **Adresse ändern** setzt die Bestätigung zurück (Schritte 2 und 3 wiederholen). Auch **Entfernen** (zurück auf die gemeinsame Adresse) macht neue Einladungslinks nötig.
- Links in E-Mails und Einladungen zeigen auf die bestätigte eigene Adresse, sonst auf `APP_URL`.
- Auf der eigenen Adresse bekommen nur Personen dieses Betriebs eine Sitzung.

## Freiwillige Einstellungen

In der `.env` der Instanz, danach `docker compose up -d`. Dort wirken nur die Variablen aus der [Vorlage](../server/.env.example). Alles andere, was die App kennt ([`.env.example`](../.env.example) im Hauptordner, z. B. `S3_*`, `JOBS_ENABLED`, `DATABASE_POOL_MAX`), gehört in eine `compose.override.yaml` unter `services: web: environment:`.

- **E-Mail:** ohne Angaben nur ins Protokoll. Für echten Versand `MAIL_TRANSPORT=smtp`, `SMTP_*` und `MAIL_FROM` setzen. Port 587 mit STARTTLS, viele Hoster sperren ausgehend 25 und 465. Der Anbieter braucht einen AV-Vertrag und Verarbeitung in der EU, die Absender-Domain SPF und DKIM. Prüfen: `docker compose logs web | grep -i "E-Mail"` nach dem nächsten Job-Lauf. Nie echte Zugänge in Testinstanzen eintragen.
- **Fotos in S3** statt im Volume `fotos`: `STORAGE_DRIVER` und `S3_*` in der `compose.override.yaml`. Eigener privater Bucket ohne Versionierung und Object Lock ([backup.md](backup.md#was-nicht-im-backup-ist)).

## Überwachung und Alarm

Alle Signale kommen ohne Personendaten, ohne Namen der Betriebe und ohne Fehlertexte aus.

| Signal | Quelle | Alarm, wenn |
|---|---|---|
| Erreichbarkeit | Überwachungsdienst ruft `https://<adresse>/api/health` auf | keine Antwort oder nicht `200` |
| Backup, volle Platte, Tang-Server | Container `backup` ruft stündlich `BACKUP_PING_URL` auf | Aufruf bleibt aus oder meldet einen Fehler (`/fail`) |
| Job gescheitert (freiwillig) | App schickt nach dem letzten Versuch oder bei Teilfehlern eine Meldung an `ALERT_WEBHOOK_URL` | sofort |
| Job lebt (freiwillig) | jeder Job ruft nach Erfolg seine Adresse aus `JOB_PING_URLS` auf | Aufruf bleibt länger als das Intervall aus |

Die ersten beiden sind für die Produktion nötig und werden bei der [Installation](server.md#malerhub-installieren) eingerichtet. Die Dienste dafür laufen **nicht** auf dem App-Server, sonst fällt der Alarm mit ihm aus. Externe Dienste nur mit AV-Vertrag, neue kostenpflichtige nur nach Rückfrage. Monitore nach Dienst oder Job benennen, nie nach einem Betrieb. Die Adressen enthalten Tokens und gehören nicht in Tickets oder Chats.

`/api/health` prüft App und Datenbank und antwortet `200 {"status":"ok","db":"ok","version":"<commit>","instance":"<name>"}` bzw. `503` ohne Details. `malerhub deploy` wartet auf dieselbe Prüfung.

Die **Provider-Übersicht** (`https://<provider-adresse>/provider`, [ADR 0033](adr/0033-betreiber-uebersicht.md)) zeigt Jobs, Zeitpläne, Sync-Läufe und Systemprüfungen. Sie ersetzt die Alarme nicht, sondern zeigt danach, wo es klemmt. Fehlerarten stehen nur in `docker compose logs web`.

### Jobs einzeln überwachen

`JOB_PING_URLS` enthält Paare `queue-name=https://…`, durch Komma getrennt. Je Job eine eigene Adresse, denn Healthchecks und Uptime Kuma vergeben je Prüfung ein eigenes Token. Nicht genannte Jobs melden sich nicht, unbekannte Namen nennt die App beim Start als Warnung.

| Job | Takt | Intervall im Monitor |
|---|---|---|
| `license-check-tick` | alle 30 min | 40 min |
| `winworker-apply` | alle 15 min (plus nach jedem Import) | 20 min |
| `reports-tick` | alle 15 min (plus nach jeder Meldung) | 20 min |
| `announcements-tick` | alle 15 min (plus nach jedem Aushang) | 20 min |
| `quiet-hours-release` | alle 15 min | 20 min |
| `reminders-tick` | alle 5 min | 10 min |
| `training-tick` | alle 30 min (plus nach Zuweisung und Antwort) | 40 min |
| `cleanup-daily` | täglich 03:15 | 25 h |

So verhält sich die App:

- **Ping:** `GET` nach jedem erfolgreichen Lauf, auch wenn nichts zu tun war, Timeout 10 s. Ein Fehler beim Ping oder Alarm lässt den Job nicht scheitern. Im Protokoll steht nie die Adresse.
- **Fehlschlag:** Jeder gescheiterte Versuch steht im Protokoll (`Jobs: <job> fehlgeschlagen (Versuch n von 4, <Fehlerart>)`). pg-boss wiederholt dreimal (Abstand 1 bzw. 5 min). Erst nach dem vierten Versuch geht per `POST` (Klartext) an `ALERT_WEBHOOK_URL`: `MalerHub: Job <job> fehlgeschlagen (<Zeitpunkt UTC>). Details: docker compose logs web`.
- **Zeitüberschreitung:** Läuft ein Lauf länger als die Ablaufzeit der Queue (Standard 15 min), gilt der Versuch als gescheitert, auch wenn er danach noch normal endet. Kein Ping, nach dem letzten Versuch der Alarm `… fehlgeschlagen, Zeitüberschreitung (…)`. Dasselbe kann beim Herunterfahren der App passieren.
- **Teilfehler:** Ein Fehler in einem Betrieb hält die anderen nicht auf. Der Job scheitert danach trotzdem als Ganzes. Ausnahme: `winworker-apply` endet normal und pingt, zusätzlich kommt bei jedem solchen Lauf `MalerHub: Job winworker-apply für <n> Betrieb(e) fehlgeschlagen (…)`.
- Ein ungültiger Wert in `ALERT_WEBHOOK_URL` oder `JOB_PING_URLS` verhindert den Start der App. Für beide nur `https://` verwenden.

Der Ping von `winworker-apply` zeigt nur, dass der Job läuft, nicht dass der Sync-Dienst im Büro Daten schickt. Das zeigen die Provider-Übersicht und im Betrieb die Seite „WinWorker-Importe“.

### Reaktion auf Alarme

Befehle jeweils im Ordner der Instanz, also nach `cd /srv/malerhub/app`.

| Alarm | Erste Schritte |
|---|---|
| `/api/health` down | `docker compose ps`, dann `logs web` und `logs db`. `503`: Datenbank nicht erreichbar (läuft sie, Platte voll?). Keine Antwort: Caddy (`docker compose ps` in `/opt/malerhub/server/proxy`), Server oder DNS. Seit 22:00 weg: Der Server wartet nach dem Neustart auf den [Tang-Server](server-installation.md#wenn-der-tang-server-ausfällt). Nach einem neuen Stand: [zurück zum vorherigen](server.md#neuen-stand-ausliefern). |
| Backup | `docker compose logs backup` nennt den Grund: Zugang zum Speicher, volle Platte oder Tang-Server. Mehr: [server.md](server.md#wenn-etwas-schiefgeht). |
| Ping eines Jobs bleibt aus | Läuft die App? `docker compose logs web \| grep "Jobs:"`: Steht dort „Start fehlgeschlagen“, laufen gar keine Jobs. Steht dort `Ping für … fehlgeschlagen`, fehlt nur das Netz zum Überwachungsdienst. Alle Jobs gleichzeitig: meist App oder Überwachungsdienst. |
| `… fehlgeschlagen` | `docker compose logs web \| grep "<job>"` zeigt die Fehlerart je Versuch. Jobs sind idempotent: Ist die Ursache behoben, holt der nächste geplante Lauf alles nach. Häufig: Datenbank, volle Platte, SMTP. Bleibt es, Inhalt nur mit Provider-Rechten in `pgboss.job` (Spalte `output`) ansehen, nichts davon in Tickets kopieren. |
| `… fehlgeschlagen, Zeitüberschreitung` | Datenbank langsam oder gesperrt (`pg_stat_activity`), SMTP hängt oder ungewöhnlich große Datenmenge (z. B. erster WinWorker-Stand). Dauert ein Lauf regulär länger, `expireInSeconds` der Queue erhöhen (Code-Änderung). |
| `winworker-apply für <n> Betrieb(e)` | `docker compose logs web \| grep "WinWorker-Übernahme"` zeigt die Fehlerarten. Welche Betriebe betroffen sind, steht bewusst weder im Alarm noch im Protokoll, das zeigt die Provider-Übersicht. Kommt alle 15 min erneut, bis die Ursache behoben ist. |

### Protokolle

`docker compose logs` je Instanz, begrenzt auf 5 × 10 MB je Dienst. Caddy schreibt keine Zugriffe mit (IP-Adressen sind personenbezogen), Postgres keine Werte aus Fehlern (`log_error_verbosity=terse`). Protokolle des Servers mit IP-Adressen bleiben höchstens 14 Tage ([privacy.md](privacy.md)).

## GitHub

**Branch-Schutz für `main`** (öffentliche Repos kostenlos, private nur mit bezahltem Tarif): Repo → Settings → Rules → Rulesets → New branch ruleset.

1. Name „main“, Enforcement status „Active“, Target branches: „Include default branch“, Bypass list leer.
2. Einschalten: „Restrict deletions“, „Block force pushes“, „Require a pull request before merging“ (Required approvals: 0, die eigenen PRs kann niemand selbst freigeben) und „Require status checks to pass“.
3. Als Status-Checks eintragen: „Lint, Typecheck, Unit/Integration (PGlite)“, „Migrationen + RLS gegen echtes Postgres“, „E2E (Playwright, Android-Viewport, PGlite)“. Die Checks der Workflows „Server“ und „Server-Verschlüsselung“ nicht: Sie laufen nur, wenn sich am Serveraufbau etwas ändert, und blockierten sonst alle anderen PRs.

KI-Agenten mergen nie, das bleibt beim Menschen ([arbeitsablauf.md](arbeitsablauf.md)).

**Repo privat stellen:** vorher Tarif und Budget klären. CI-Minuten kosten dann, in den Abrechnungseinstellungen ein Budget mit „Stop usage when budget limit is reached“ setzen. Ist es aufgebraucht, läuft keine CI, und `malerhub deploy app` geht nur noch mit `SKIP_CI=1`. Der Server braucht ein Token zum Lesen ([server-installation.md](server-installation.md#1-app-server-mit-sauberem-ubuntu-bestellen)).

## Postgres-Hauptversion wechseln

Geht nicht von selbst: `maintenance` holt nur kleine Versionen. Ein Wechsel (z. B. 17 auf 18) ist ein eigener, geplanter Schritt über Backup und Wiederherstellung, zuerst in Staging. Dafür gibt es noch keine Anleitung.

## Offen / später

- Deployment per Knopf in der Provider-Oberfläche.
- Eigener GitHub-Runner ([ADR 0041](adr/0041-instanz-je-compose-datei.md)).
- HSTS `preload` erst, wenn alle Subdomains dauerhaft HTTPS haben (schwer rückgängig zu machen).
