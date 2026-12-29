#!/usr/bin/env bash
# Prüft den ganzen Ablauf des Servers mit Docker: einrichten, aktualisieren, scheitern, sichern, zurückspielen.
#   server/test.sh            (KEEP=1 lässt die Umgebung danach stehen)
# Arbeitet mit einer Kopie des letzten Commits, eigenem Projektnamen und eigenen Ports. Nie auf einem echten Server.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
export COMPOSE_PROJECT_NAME=malerhub-test OHNE_CI=1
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
commit_on() {
  (cd "$work/dev" && git checkout -q -B "$1" origin/main && printf '%s\n' "$2" >>server/Dockerfile &&
    git -c user.name=Test -c user.email=test@example.test commit -qam "Test: $2" && git push -q -f origin "$1" && git fetch -q && git rev-parse HEAD)
}
url() { curl -sk --noproxy '*' -m 5 --connect-to "::127.0.0.1:18443" -o "${3:-/dev/null}" -w '%{http_code}' "https://$1.$domain$2" || true; }
version() { url "$1" /api/health "$work/health" >/dev/null; jq -r .version "$work/health"; }
sql() { docker compose exec -T "$1" psql -U postgres -d malerhub -v ON_ERROR_STOP=1 -Atqc "$2"; }
expect() { [ "$2" = "$3" ] || die "$1: erwartet '$3', war '$2'"; ok "$1"; }
refused() { local what="$1"; shift; if "$@" >"$work/out" 2>&1; then cat "$work/out"; die "$what hätte scheitern müssen"; fi; ok "$what wird abgelehnt: $(grep -m1 FEHLER "$work/out" || tail -1 "$work/out")"; }

step "Einrichten"
refused "Ungültige Domain" ./malerhub start <<<"https://Falsch"
[ ! -e .env ] || die ".env trotz ungültiger Domain"
./malerhub start <<<"$domain" | tee "$work/start.log" | grep -v '^https://betreiber.*#'
first="$(git rev-parse HEAD)"
grep -q "^https://betreiber.$domain/betreiber/einladung#" "$work/start.log" || die "kein Anmeldelink"
expect ".env nur für root lesbar" "$(stat -c %a .env)" 600
expect "Produktion läuft" "$(version app)" "$first"
expect "Staging läuft" "$(version staging)" "$first"
expect "Betreiber-Seite auf ihrer Adresse" "$(url betreiber /betreiber/anmelden)" 200
expect "Betreiber-Seite nicht auf der App-Adresse" "$(url app /betreiber/anmelden)" 404
expect "Zertifikatsabfrage nicht von außen" "$(url app '/api/tls/ask?domain=x')" 404
printf 'FROM malerhub:produktion\nCOPY . /context\nRUN test ! -e /context/server\n' >"$work/Dockerfile"
docker build -q --network none -f "$work/Dockerfile" .. >/dev/null || die "server/ (mit .env) landet im Image-Bau"
ok ".env landet nicht im Image-Bau"

step "Trennung"
expect "app_login ohne Sonderrechte" "$(sql db "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='app_login'")" f
expect "app_login ohne SET ROLE ohne Rechte" "$(sql db "SELECT has_table_privilege('app_login','tenants','SELECT')")" f
connects() { docker compose exec -T web-staging node -e \
  "require('net').connect({port:5432,host:'$1',timeout:3000}).on('connect',()=>process.exit(0)).on('timeout',()=>process.exit(1)).on('error',()=>process.exit(1))"; }
connects db-staging || die "Staging erreicht die eigene Datenbank nicht"
! connects "$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(docker compose ps -q db)")" || die "Staging erreicht die Produktions-Datenbank"
ok "Staging erreicht die Produktions-Datenbank nicht"

step "Backup"
docker run -d --name malerhub-test-ping --network malerhub-test_egress --network-alias ping --entrypoint node malerhub:produktion \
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

step "Aktualisieren"
second="$(commit_on main '# zweiter Stand')"
./malerhub update
expect "Staging hat den neuen Stand" "$(version staging)" "$second"
expect "Produktion bleibt" "$(version app)" "$first"
./malerhub freigeben
expect "Produktion hat den neuen Stand" "$(version app)" "$second"
./malerhub rueckgaengig
expect "Rückgängig" "$(version app)" "$first"
./malerhub freigeben
expect "Erneut freigegeben" "$(version app)" "$second"

step "Kaputte Stände"
commit_on main 'COPY --from=build /repo/package.json /tools/scripts/setup.mjs' >/dev/null
refused "Scheiternde Datenbank-Anpassung" ./malerhub update
expect "Staging läuft weiter" "$(version staging)" "$second"
reset_main() { (cd "$work/dev" && git push -q -f origin "$second:main" && git fetch -q); }
reset_main
broken="$(commit_on main 'CMD ["node", "-e", "process.exit(1)"]')"
refused "App, die nicht startet" ./malerhub update
expect "Staging läuft weiter" "$(version staging)" "$second"
docker tag "malerhub:$broken" malerhub:staging # als wäre es auf Staging nicht aufgefallen
refused "Kaputter Stand in der Produktion" ./malerhub freigeben
expect "Produktion läuft weiter" "$(version app)" "$second"
reset_main
commit_on versuch '# nur ein Versuch' >/dev/null
./malerhub update versuch
refused "Freigabe eines Stands außerhalb von main" ./malerhub freigeben

step "Wiederherstellen"
damage() { sql db "SET client_min_messages = error; UPDATE tenants SET name = 'beschädigt'; DROP SCHEMA drizzle CASCADE"; }
tenant() { sql db 'SELECT name FROM tenants'; }
newest() { docker compose exec -T backup restic snapshots --json | jq -r '.[-1].short_id'; }
damage
./malerhub zurueck
expect "Neuestes Backup eingespielt" "$(tenant)" Testbetrieb
good="$(newest)"
damage
refused "Unbekanntes Backup" ./malerhub zurueck deadbeef
expect "Datenbank unverändert" "$(tenant)" beschädigt
# Die Schleife sichert inzwischen den Schaden: Das neueste Backup hilft nicht mehr, ein älteres schon.
for _ in $(seq 60); do [ "$(newest)" = "$good" ] || break; sleep 1; done
refused "Neuestes Backup mit demselben Schaden" ./malerhub zurueck
./malerhub zurueck "$good"
expect "Älteres Backup eingespielt" "$(tenant)" Testbetrieb
expect "Produktion läuft" "$(version app)" "$second"

step "Backup scheitert"
cp .env "$work/env"
sed -i 's/^BACKUP_PASSWORD=.*/BACKUP_PASSWORD=falsch/' .env
./malerhub start >/dev/null
wait_ping /ping/fail
third="$(commit_on main '# dritter Stand')"
./malerhub update
refused "Freigabe ohne Backup" ./malerhub freigeben
expect "Produktion bleibt" "$(version app)" "$second"
cp "$work/env" .env
./malerhub start >/dev/null

step "Betreiber, Demo, Wartung"
sql db "INSERT INTO operator_passkeys (operator_id, public_key, credential_id, counter, device_type, backed_up)
  SELECT id, 'x', 'x', 0, 'singleDevice', false FROM operators"
./malerhub link >"$work/out"
grep -q "/betreiber/einladung#" "$work/out" || die "kein neuer Link"
expect "Altes Gerät gesperrt" "$(sql db 'SELECT count(*) FROM operator_passkeys')" 0
./malerhub tool operator --list >"$work/out"
grep -q Betreiber "$work/out" || die "Betreiber-Skripte laufen nicht"
./malerhub demo >/dev/null
[ "$(sql db-staging 'SELECT count(*) FROM tenants')" -gt 0 ] || die "keine Demo-Daten"
expect "Demo nicht in der Produktion" "$(sql db 'SELECT count(*) FROM tenants')" 1
./malerhub wartung
./malerhub freigeben
expect "Nach der Wartung" "$(version app)" "$third"

step "Alles bestanden"
