#!/usr/bin/env bash
# Prüft den ganzen Ablauf des Servers mit Docker: einrichten, aktualisieren, scheitern, sichern, zurückspielen.
#   server/test.sh            (KEEP=1 lässt die Umgebung danach stehen)
# Arbeitet mit einer Kopie des letzten Commits, eigenem Projektnamen und eigenen Ports. Nie auf einem echten Server.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
export COMPOSE_PROJECT_NAME=malerhub-test
domain=malerhub.localhost # Caddy stellt dafür eigene Zertifikate aus
work="$(mktemp -d)"

step() { printf '\n### %s\n' "$*"; }
die() { echo "FEHLGESCHLAGEN: $*" >&2; exit 1; }
ok() { echo "ok: $*"; }
[ -z "$(docker images -q malerhub)" ] || die "Hier gibt es schon Images namens malerhub. Der Test löscht sie, also nicht auf einem echten Server ausführen."

finish() {
  local rc=$?
  cd "$work/server/server" 2>/dev/null || exit "$rc"
  if [ "$rc" != 0 ]; then docker compose --profile staging logs --tail 30 setup web backup setup-staging web-staging || true; fi
  if [ -z "${KEEP:-}" ]; then
    docker rm -f malerhub-test-ping >/dev/null 2>&1 || true
    docker compose --profile staging --profile demo down -v --remove-orphans >/dev/null 2>&1 || true
    docker images malerhub --format 'malerhub:{{.Tag}}' | xargs -r docker rmi -f >/dev/null 2>&1 || true
    rm -rf "$work"
  fi
  exit "$rc"
}
trap finish EXIT

# Attrappe für die CI-Abfrage von malerhub: grün, außer für Commits in $work/red. Merkt sich die Anfragen.
mkdir "$work/bin"
: >"$work/red"
cat >"$work/bin/curl" <<CURL
#!/usr/bin/env bash
cat >/dev/null
echo "\$*" >>"$work/ci-requests"
sha="\$(sed -E 's/.*head_sha=([0-9a-f]+).*/\\1/' <<<"\$*")"
if grep -q "\$sha" "$work/red"; then conclusion=failure; else conclusion=success; fi
echo "{\"workflow_runs\":[{\"conclusion\":\"\$conclusion\"}]}"
CURL
chmod +x "$work/bin/curl"
real_curl="$(command -v curl)"
export PATH="$work/bin:$PATH"

# "GitHub" (bare), Entwicklung und Server als drei Klone.
git clone -q --bare "$repo" "$work/github.git"
git -C "$work/github.git" update-ref refs/heads/main "$(git -C "$repo" rev-parse HEAD)"
git -C "$work/github.git" symbolic-ref HEAD refs/heads/main
git clone -q "$work/github.git" "$work/dev"
git clone -q "$work/github.git" "$work/server"
cd "$work/server/server"
cat >compose.override.yaml <<'YAML'
services:
  caddy:
    ports: !override ["127.0.0.1:18443:443"]
YAML

# commit_on <branch> <text>: Änderung am Image für alle Stände, ohne die App neu zu bauen
commit_on() { (cd "$work/dev" && git checkout -q -B "$1" origin/main); commit_on_current "$@"; }
commit_on_current() {
  (cd "$work/dev" && printf '%s\n' "$2" >>server/Dockerfile &&
    git -c user.name=Test -c user.email=test@example.test commit -qam "Test: $2" && git push -q -f origin "$1" && git fetch -q && git rev-parse HEAD)
}
url() { "$real_curl" -sk --noproxy '*' -m 5 --connect-to "::127.0.0.1:18443" -o "${3:-/dev/null}" -w '%{http_code}' "https://$1.$domain$2" || true; }
version() { rm -f "$work/health"; [ "$(url "$1" /api/health "$work/health")" != 200 ] || jq -r .version "$work/health"; }
sql() { docker compose exec -T "$1" psql -U postgres -d malerhub -v ON_ERROR_STOP=1 -Atqc "$2"; }
expect() { [ "$2" = "$3" ] || die "$1: erwartet '$3', war '$2'"; ok "$1"; }
refused() { local what="$1"; shift; if "$@" >"$work/out" 2>&1; then cat "$work/out"; die "$what hätte scheitern müssen"; fi; ok "$what wird abgelehnt: $(grep -m1 FEHLER "$work/out" || tail -1 "$work/out")"; }

step "Einrichten"
refused "Ungültige Domain" ./malerhub start <<<"https://Falsch"
[ ! -e .env ] || die ".env trotz ungültiger Domain"
./malerhub start <<<"$domain" | tee "$work/start.log" | grep -v '^https://provider.*#'
first="$(git rev-parse HEAD)"
grep -q "^https://provider.$domain/provider/einladung#" "$work/start.log" || die "kein Anmeldelink"
expect ".env nur für root lesbar" "$(stat -c %a .env)" 600
expect "Produktion läuft" "$(version app)" "$first"
expect "Staging läuft" "$(version staging)" "$first"
expect "Provider-Seite auf ihrer Adresse" "$(url provider /provider/anmelden)" 200
expect "Provider-Seite nicht auf der App-Adresse" "$(url app /provider/anmelden)" 404
expect "Zertifikatsabfrage nicht von außen" "$(url app '/api/tls/ask?domain=x')" 404
docker compose --profile staging logs setup setup-staging >"$work/out"
! grep -q einladung "$work/out" || die "Anmeldelink steht im Protokoll eines Containers"
ok "Anmeldelink steht in keinem Protokoll"
printf 'FROM malerhub:production\nCOPY . /context\nRUN test ! -e /context/server\n' >"$work/Dockerfile"
docker build -q --network none -f "$work/Dockerfile" .. >/dev/null || die "server/ (mit .env) landet im Image-Bau"
ok ".env landet nicht im Image-Bau"
# push_key <dienst>: öffentlicher Schlüssel, wenn er zum geheimen passt und die Kontaktadresse gesetzt ist
push_key() { docker compose --profile staging exec -T "$1" node -e "
  const e = process.env, pair = require('crypto').createECDH('prime256v1');
  pair.setPrivateKey(e.VAPID_PRIVATE_KEY, 'base64url');
  if (e.VAPID_SUBJECT && pair.getPublicKey('base64url') === e.VAPID_PUBLIC_KEY) console.log(e.VAPID_PUBLIC_KEY)" || true; }
[ -n "$(push_key web)" ] || die "Push in der Produktion nicht eingerichtet"
[ -n "$(push_key web-staging)" ] || die "Push in Staging nicht eingerichtet"
[ "$(push_key web)" != "$(push_key web-staging)" ] || die "Staging nutzt die Push-Schlüssel der Produktion"
ok "Push eingerichtet, Staging mit eigenen Schlüsseln"

step "Trennung"
expect "app_login ohne Sonderrechte" "$(sql db "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='app_login'")" f
expect "app_login ohne SET ROLE ohne Rechte" "$(sql db "SELECT has_table_privilege('app_login','tenants','SELECT')")" f
connects() { docker compose exec -T web-staging node -e \
  "require('net').connect({port:5432,host:'$1',timeout:3000}).on('connect',()=>process.exit(0)).on('timeout',()=>process.exit(1)).on('error',()=>process.exit(1))"; }
connects db-staging || die "Staging erreicht die eigene Datenbank nicht"
! connects "$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(docker compose ps -q db)")" || die "Staging erreicht die Produktions-Datenbank"
ok "Staging erreicht die Produktions-Datenbank nicht"

step "Backup"
docker run -d --name malerhub-test-ping --network malerhub-test_egress --network-alias ping --entrypoint node malerhub:production \
  -e "require('http').createServer((q,r)=>{console.log(q.url);r.end()}).listen(8080)" >/dev/null
pings() { docker logs malerhub-test-ping 2>&1; }
wait_ping() { for _ in $(seq 60); do [ "$(pings | tail -1)" != "$1" ] || { ok "Alarm-Adresse bekommt $1"; return; }; sleep 1; done; die "Ping $1 fehlt (zuletzt: $(pings | tail -1))"; }
sql db "INSERT INTO tenants (name, slug) VALUES ('Testbetrieb', 'testbetrieb')"
# Ein anderer Pfad als /local gilt dem Skript als externer Speicher.
sed -i 's#^BACKUP_REPOSITORY=.*#BACKUP_REPOSITORY=/local/extern#; s#^BACKUP_PING_URL=.*#BACKUP_PING_URL=http://ping:8080/ping#' .env
./malerhub start >/dev/null
wait_ping /ping
./malerhub backup | tee "$work/out"
grep -q "Probe-Wiederherstellung erfolgreich" "$work/out" || die "Probe fehlt"
docker compose exec -T -e DISK_LIMIT=0 backup timeout 20 bash /backup.sh loop >"$work/out" 2>&1 || true
grep -q "PLATTE ZU" "$work/out" || { cat "$work/out"; die "keine Warnung bei voller Platte"; }
wait_ping /ping/fail
# Tang-Server weg: kein Neustart, dafür Alarm, bis er wieder antwortet. systemctl ersetzt, damit hier nichts neu startet.
mkdir -p "$work/bin"
printf '#!/bin/sh\nexit 0\n' | tee "$work/bin/systemctl" >"$work/bin/logger"
chmod +x "$work"/bin/*
printf '#!/bin/sh\necho "Tang fehlt."\nexit 1\n' >encrypt.sh
refused "Neustart ohne Tang-Server" env PATH="$work/bin:$PATH" ./malerhub reboot-if-needed
docker compose exec -T backup timeout 20 bash /backup.sh loop >"$work/out" 2>&1 || true
grep -q "NEUSTART NICHT MÖGLICH: Tang fehlt" "$work/out" || { cat "$work/out"; die "kein Alarm ohne Tang-Server"; }
printf '#!/bin/sh\nexit 0\n' >encrypt.sh
PATH="$work/bin:$PATH" ./malerhub reboot-if-needed >/dev/null
docker compose exec -T backup timeout 20 bash /backup.sh loop >"$work/out" 2>&1 || true
if grep -q "NEUSTART" "$work/out"; then die "Alarm bleibt nach Rückkehr des Tang-Servers"; fi
git checkout -q encrypt.sh
ok "Alarm bei fehlendem Tang-Server"
refused "Probe ohne Produktions-Datenbank" docker compose exec -T -e PGHOST=nirgends backup bash /backup.sh test
timeout 30 ./malerhub backups >/dev/null || die "Die abgebrochene Probe blockiert weitere Backups"
ok "Abgebrochene Probe blockiert nichts"

step "Aktualisieren"
second="$(commit_on main '# zweiter Stand')"
./malerhub update
expect "Staging hat den neuen Stand" "$(version staging)" "$second"
expect "Produktion bleibt" "$(version app)" "$first"
echo "$second" >"$work/red"
refused "Freigabe ohne grüne CI" ./malerhub release
refused "Update ohne grüne CI" ./malerhub update
: >"$work/red"
# Die SSH-Verbindung bricht mitten in der Freigabe ab.
setsid ./malerhub release >/dev/null 2>&1 &
sleep 2
kill -HUP -- "-$!"
for _ in $(seq 60); do [ "$(version app)" != "$second" ] || break; sleep 1; done
flock -w 60 .lock true
expect "Freigabe läuft trotz Verbindungsabbruch zu Ende" "$(version app)" "$second"
expect "Serverdateien gehören zum Stand der Produktion" "$(git rev-parse HEAD)" "$second"
./malerhub rollback
expect "Rückgängig" "$(version app)" "$first"
expect "Serverdateien ebenso" "$(git rev-parse HEAD)" "$first"
# Abbruch zwischen Umbenennen und Start: Es zählt, was läuft.
docker tag "malerhub:$second" malerhub:production
./malerhub release
expect "Erneut freigegeben" "$(version app)" "$second"

step "Kaputte Stände"
echo '# von Hand geändert' >>Dockerfile
between="$(commit_on main '# Zwischenstand')"
./malerhub update
refused "Freigabe bei von Hand geänderten Serverdateien" ./malerhub release
expect "Produktion läuft weiter" "$(version app)" "$second"
git checkout -q Dockerfile
expect "Staging hat den Zwischenstand" "$(version staging)" "$between"
(cd "$work/dev" && git push -q -f origin "$second:main" && git fetch -q)
SKIP_CI=1 ./malerhub update
commit_on main 'COPY --from=build /repo/package.json /tools/scripts/setup.mjs' >/dev/null
refused "Scheiternde Datenbank-Anpassung" ./malerhub update
expect "Staging läuft weiter" "$(version staging)" "$second"
reset_main() { (cd "$work/dev" && git push -q -f origin "$second:main" && git fetch -q); }
reset_main
broken="$(commit_on main 'CMD ["node", "-e", "process.exit(1)"]')"
refused "App, die nicht startet" ./malerhub update
expect "Staging läuft weiter" "$(version staging)" "$second"
# Als wäre es auf Staging nicht aufgefallen: gleicher Stand mit einem Startbefehl, der nur dort funktioniert.
docker tag "malerhub:$broken" malerhub:staging
printf 'services: { web-staging: { command: [node, server.js] } }\n' >"$work/staging-only.yaml"
docker compose -f compose.yaml -f compose.override.yaml -f "$work/staging-only.yaml" up -d --wait --no-deps web-staging
refused "Kaputter Stand in der Produktion" ./malerhub release
expect "Produktion läuft weiter" "$(version app)" "$second"
reset_main
(cd "$work/dev" && git checkout -q -B versuch origin/main && echo '# Versuch' >>server/Caddyfile && git add server)
trial="$(commit_on_current versuch '# nur ein Versuch')"
./malerhub update versuch
expect "Versuch läuft auf Staging" "$(version staging)" "$trial"
expect "Serverdateien der Produktion bleiben" "$(git rev-parse HEAD)" "$second"
refused "Freigabe eines Stands außerhalb von main" ./malerhub release

step "Wiederherstellen"
damage() { sql db "SET client_min_messages = error; UPDATE tenants SET name = 'beschädigt'; DROP SCHEMA drizzle CASCADE"; }
tenant() { sql db 'SELECT name FROM tenants'; }
newest() { docker compose exec -T backup restic snapshots --json | jq -r '.[-1].short_id'; }
damage
./malerhub restore
expect "Neuestes Backup eingespielt" "$(tenant)" Testbetrieb
good="$(newest)"
damage
refused "Unbekanntes Backup" ./malerhub restore deadbeef
expect "Datenbank unverändert" "$(tenant)" beschädigt
# Die Schleife sichert inzwischen den Schaden: Das neueste Backup hilft nicht mehr, ein älteres schon.
for _ in $(seq 60); do [ "$(newest)" = "$good" ] || break; sleep 1; done
refused "Neuestes Backup mit demselben Schaden" ./malerhub restore
./malerhub restore "$good"
expect "Älteres Backup eingespielt" "$(tenant)" Testbetrieb
expect "Produktion läuft" "$(version app)" "$second"

step "Backup scheitert"
cp .env "$work/env"
sed -i 's/^BACKUP_PASSWORD=.*/BACKUP_PASSWORD=falsch/' .env
./malerhub start >/dev/null
wait_ping /ping/fail
third="$(commit_on main '# dritter Stand')"
./malerhub update
refused "Freigabe ohne Backup" ./malerhub release
expect "Produktion bleibt" "$(version app)" "$second"
cp "$work/env" .env
./malerhub start >/dev/null

step "Provider, Demo, Wartung"
sql db "INSERT INTO operator_passkeys (operator_id, public_key, credential_id, counter, device_type, backed_up)
  SELECT id, 'x', 'x', 0, 'singleDevice', false FROM operators"
./malerhub link >"$work/out"
grep -q "/provider/einladung#" "$work/out" || die "kein neuer Link"
expect "Altes Gerät gesperrt" "$(sql db 'SELECT count(*) FROM operator_passkeys')" 0
./malerhub tool provider --list >"$work/out"
grep -q Provider "$work/out" || die "Provider-Skripte laufen nicht"
ENTRA_CLIENT_SECRET="test" ./malerhub tool entra --tenant testbetrieb --directory-id 11111111-1111-4111-8111-111111111111 --client-id test >"$work/out" ||
  { cat "$work/out"; die "Microsoft-Anmeldung einrichten"; }
ok "Provider-Skripte laufen"
./malerhub demo >/dev/null
[ "$(sql db-staging 'SELECT count(*) FROM tenants')" -gt 0 ] || die "keine Demo-Daten"
expect "Demo nicht in der Produktion" "$(sql db 'SELECT count(*) FROM tenants')" 1
./malerhub maintenance
./malerhub release
expect "Nach der Wartung" "$(version app)" "$third"

step "Neustart des Servers: App ist vor der Datenbank bereit"
docker compose stop web db
since="$(date +%s)"
docker compose start web 2>/dev/null || docker start "$(docker compose ps -aq web)" >/dev/null
sleep 6
docker compose start db
for _ in $(seq 40); do docker compose logs --since "$since" web >"$work/out" 2>&1; ! grep -q "Jobs: gestartet" "$work/out" || break; sleep 1; done
grep -q "Jobs: gestartet" "$work/out" || { cat "$work/out"; die "Hintergrund-Jobs starten nicht"; }
ok "Hintergrund-Jobs starten, sobald die Datenbank da ist"
expect "Produktion läuft" "$(version app)" "$third"

step "Alles bestanden"
