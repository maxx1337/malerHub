#!/usr/bin/env bash
# Prüft den ganzen Ablauf des Servers mit Docker: Instanzen anlegen, aktualisieren, scheitern, sichern, zurückspielen.
#   server/test.sh            (KEEP=1 lässt die Umgebung danach stehen)
# Arbeitet mit einer Kopie des letzten Commits, eigenem Ordner und eigenem Port. Nie auf einem echten Server.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
domain=malerhub.localhost
work="$(mktemp -d)"
export MALERHUB_INSTANCES="$work/instances"

step() { printf '\n### %s\n' "$*"; }
die() { echo "FEHLGESCHLAGEN: $*" >&2; exit 1; }
ok() { echo "ok: $*"; }
[ -z "$(docker images -q malerhub)$(docker ps -aqf name=malerhub-proxy)" ] ||
  die "Hier gibt es schon MalerHub. Der Test löscht Images und Volumes, also nicht auf einem echten Server ausführen."

# at <instanz> <befehl …>
at() { (cd "$MALERHUB_INSTANCES/$1" && "${@:2}"); }
finish() {
  local rc=$? name
  for name in "$MALERHUB_INSTANCES"/*/; do
    [ -d "$name" ] || continue
    name="$(basename "$name")"
    if [ "$rc" != 0 ]; then at "$name" docker compose logs --tail 30 setup web backup || true; fi
    [ -n "${KEEP:-}" ] || at "$name" docker compose --profile demo --profile tool --profile backup down -v --remove-orphans >/dev/null 2>&1 || true
  done
  if [ "$rc" != 0 ]; then (cd "$work/server/server/proxy" && docker compose logs --tail 30) || true; fi
  if [ -z "${KEEP:-}" ]; then
    docker rm -f malerhub-test-ping >/dev/null 2>&1 || true
    (cd "$work/server/server/proxy" && docker compose down -v) >/dev/null 2>&1 || true
    docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^malerhub(-backup|-caddy)?:' | xargs -r docker rmi -f >/dev/null 2>&1 || true
    rm -rf "$work"
  fi
  exit "$rc"
}
trap finish EXIT

# Attrappe für die CI-Abfrage von malerhub: grün, außer für Commits in $work/red. Dazu Befehle, die hier nichts tun dürfen.
mkdir "$work/bin"
: >"$work/red"
cat >"$work/bin/curl" <<CURL
#!/usr/bin/env bash
cat >/dev/null
sha="\$(sed -E 's/.*head_sha=([0-9a-f]+).*/\\1/' <<<"\$*")"
if grep -q "\$sha" "$work/red"; then conclusion=failure; else conclusion=success; fi
echo "{\"workflow_runs\":[{\"conclusion\":\"\$conclusion\"}]}"
CURL
printf '#!/bin/sh\nexit 0\n' | tee "$work/bin/systemctl" >"$work/bin/logger"
chmod +x "$work"/bin/*
real_curl="$(command -v curl)"
export PATH="$work/bin:$PATH"

# "GitHub" (bare), Entwicklung und Server als drei Klone.
git clone -q --bare "$repo" "$work/github.git"
git -C "$work/github.git" update-ref refs/heads/main "$(git -C "$repo" rev-parse HEAD)"
git -C "$work/github.git" symbolic-ref HEAD refs/heads/main
git clone -q "$work/github.git" "$work/dev"
git clone -q "$work/github.git" "$work/server"
cd "$work/server/server"
{
  printf 'services: { caddy: { ports: !override ["127.0.0.1:18443:443"], labels: { caddy.local_certs: "" } } }\n'
  [ -e /proc/net/if_inet6 ] || printf 'networks: { production: { enable_ipv6: false }, staging: { enable_ipv6: false } }\n'
} >proxy/compose.override.yaml # eigener Port, von Caddy selbst ausgestellte Zertifikate

# commit_on <branch> <text> [datei]: Änderung für alle Stände, ohne die App neu zu bauen
commit_on() { (cd "$work/dev" && git checkout -q -B "$1" origin/main); commit_on_current "$@"; }
commit_on_current() {
  (cd "$work/dev" && printf '%s\n' "$2" >>"server/${3:-Dockerfile}" &&
    git -c user.name=Test -c user.email=test@example.test commit -qam "Test: $2" && git push -q -f origin "$1" && git fetch -q && git rev-parse HEAD)
}
main_to() { (cd "$work/dev" && git push -q -f origin "$1:main" && git fetch -q); }
url() { "$real_curl" -sk --noproxy '*' -m 5 --connect-to "::127.0.0.1:18443" -D "$work/headers" -o "${3:-/dev/null}" -w '%{http_code}' "${@:4}" "https://$1$2" || true; }
health() { rm -f "$work/health"; [ "$(url "$1.$domain" /api/health "$work/health")" != 200 ] || jq -r "$2" "$work/health"; }
version() { health "$1" .version; }
wait_version() { for _ in $(seq 60); do [ "$(version "$1")" != "$2" ] || return 0; sleep 1; done; }
sql() { at "$1" docker compose exec -T db psql -U postgres -d malerhub -v ON_ERROR_STOP=1 -Atqc "$2"; }
env_set() { sed -i "s#^$2=.*#$2=$3#" "$MALERHUB_INSTANCES/$1/.env"; }
expect() { [ "$2" = "$3" ] || die "$1: erwartet '$3', war '$2'"; ok "$1"; }
refused() { local what="$1"; shift; if "$@" >"$work/out" 2>&1; then cat "$work/out"; die "$what hätte scheitern müssen"; fi; ok "$what wird abgelehnt: $(grep -m1 FEHLER "$work/out" || tail -1 "$work/out")"; }
backup() { at app docker compose exec -T backup "$@"; }
# Ein Durchlauf der Schleife im Backup-Container. Statt zu warten, nennt er die Pause ("Pause 3600") und endet.
loop_once() { # loop_once [VARIABLE=wert …]
  # shellcheck disable=SC2016 # läuft im Container
  backup env "$@" bash -c 'sleep() { if [ "$1" -lt 60 ]; then command sleep "$1"; else echo "Pause $1"; kill $$; fi; }
    export -f sleep; exec backup.sh loop' >"$work/out" 2>&1 || true
}
in_out() { grep -q -- "$1" "$work/out" || { cat "$work/out"; die "$2"; }; }

step "Instanzen anlegen"
refused "Ungültige Adresse" ./malerhub new https://Falsch --production
# Auch die erste Produktion nimmt nur main mit grüner CI.
git rev-parse HEAD >"$work/red"
refused "Neue Produktion ohne grüne CI" ./malerhub new "app.$domain" --production
in_out "ist für .* nicht (oder noch nicht) grün" "falscher Grund"
: >"$work/red"
branch="$(commit_on feature/start '# nicht gemergt')"
git fetch -q origin feature/start
git checkout -q --detach "$branch"
refused "Neue Produktion aus einem Branch" ./malerhub new "app.$domain" --production
in_out "gehört nicht zu main" "falscher Grund"
git checkout -q -
[ ! -e "$MALERHUB_INSTANCES/app" ] || die "Abgelehnte Produktion hinterlässt einen Ordner"
./malerhub new "app.$domain" --production | tee "$work/start.log" | grep -v '^https://provider.*#'
first="$(git rev-parse HEAD)"
grep -q "^https://provider.$domain/provider/einladung#" "$work/start.log" || die "kein Anmeldelink"
./malerhub new "staging.$domain" >/dev/null
refused "Zweite Produktion" ./malerhub new "zwei.$domain" --production
refused "Instanz mit dem Namen main" ./malerhub new "main.$domain"
refused "Vorhandener Name" ./malerhub new "app.$domain"
expect ".env nur für root lesbar" "$(stat -c %a "$MALERHUB_INSTANCES/app/.env")" 600
expect "Produktion läuft" "$(version app)" "$first"
expect "Staging läuft" "$(version staging)" "$first"
expect "Instanz nennt ihren Namen" "$(health staging .instance)" staging
expect "Provider-Seite auf ihrer Adresse" "$(url "provider.$domain" /provider/anmelden)" 200
grep -qi '^content-security-policy:' "$work/headers" || die "CSP fehlt"
expect "Provider-Seite nicht auf der App-Adresse" "$(url "app.$domain" /provider/anmelden)" 404
grep -qi '^strict-transport-security: max-age=63072000' "$work/headers" || die "HSTS fehlt"
! grep -qi '^server:' "$work/headers" || die "Caddy nennt sich im Kopf Server"
! grep -qi '^x-robots-tag' "$work/headers" || die "Produktion ist für Suchmaschinen gesperrt"
url "provider-staging.$domain" /provider/anmelden >/dev/null
grep -qi '^x-robots-tag: noindex' "$work/headers" || die "Staging darf in Suchmaschinen"
ok "Kopfzeilen"
expect "Caddy veröffentlicht genau die drei Ports" "$(cd proxy && docker compose -f compose.yaml config --format json |
  jq -r '[.services.caddy.ports[] | "\(.published):\(.target)/\(.protocol)"] | sort | join(" ")')" "443:443/tcp 443:443/udp 80:80/tcp"
grep -q ' 308 ' <<<"$(printf 'GET / HTTP/1.1\r\nHost: app.%s\r\nConnection: close\r\n\r\n' "$domain" |
  (cd proxy && docker compose exec -T caddy nc -w 5 127.0.0.1 80) | head -1)" || die "HTTP leitet nicht auf HTTPS um"
ok "HTTP leitet auf HTTPS um"
expect "Zertifikatsabfrage nicht von außen" "$(url "app.$domain" '/api/tls/ask?domain=x')" 404
sql app "INSERT INTO tenants (name, slug) VALUES ('Testbetrieb', 'testbetrieb')"
expect "Unbekannte Adresse bekommt kein Zertifikat" "$(url kunde.localhost /api/health)" 000
sql app "INSERT INTO tenant_domains (tenant_id, hostname, verification_token, verified_at) SELECT id, 'kunde.localhost', 'x', now() FROM tenants"
expect "Eigene Adresse eines Betriebs" "$(url kunde.localhost /api/health)" 200
at app docker compose run --rm -T tool module --tenant testbetrieb --list >/dev/null || die "Module anzeigen"
link="$(at app docker compose run --rm -T tool create-invite --tenant testbetrieb --new-admin "Erste Admin")"
[[ "$link" == https://kunde.localhost/einladung#* ]] || die "Der Einladungslink zeigt nicht auf die eigene Adresse des Betriebs"
url kunde.localhost /api/auth/invite/start "$work/out" -H 'Content-Type: application/json' -H 'Origin: https://kunde.localhost' \
  --data "{\"token\":\"${link#*#}\"}" >/dev/null
expect "Einladung gilt" "$(jq -r .displayName "$work/out")" "Erste Admin"
key="$(at app docker compose run --rm -T tool import-key --tenant testbetrieb --create Test | grep -o 'mh_imp_[A-Za-z0-9_-]*')"
import() { url "app.$domain" /api/import/winworker/v1 /dev/null -H "Authorization: Bearer $1" -H 'Content-Type: application/json' --data '{}'; }
expect "Import-Schlüssel gilt, leere Daten nicht" "$(import "$key")" 400
expect "Falscher Import-Schlüssel" "$(import "${key%????}xxxx")" 401
for name in app staging; do at "$name" docker compose logs setup; done >"$work/out"
! grep -q einladung "$work/out" || die "Anmeldelink steht im Protokoll eines Containers"
ok "Anmeldelink steht in keinem Protokoll"
# push_key <instanz>: öffentlicher Schlüssel, wenn er zum geheimen passt und die Kontaktadresse gesetzt ist
push_key() { at "$1" docker compose exec -T web node -e "
  const e = process.env, pair = require('crypto').createECDH('prime256v1');
  pair.setPrivateKey(e.VAPID_PRIVATE_KEY, 'base64url');
  if (e.VAPID_SUBJECT && pair.getPublicKey('base64url') === e.VAPID_PUBLIC_KEY) console.log(e.VAPID_PUBLIC_KEY)" || true; }
[ -n "$(push_key app)" ] || die "Push in der Produktion nicht eingerichtet"
[ -n "$(push_key staging)" ] || die "Push in Staging nicht eingerichtet"
[ "$(push_key app)" != "$(push_key staging)" ] || die "Staging nutzt die Push-Schlüssel der Produktion"
ok "Push eingerichtet, jede Instanz mit eigenen Schlüsseln"

step "Trennung"
expect "app_login ohne Sonderrechte" "$(sql app "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='app_login'")" f
expect "app_login ohne SET ROLE ohne Rechte" "$(sql app "SELECT has_table_privilege('app_login','tenants','SELECT')")" f
expect "app_user ohne Betrieb sieht nichts" "$(sql app 'SET ROLE app_user; SELECT count(*) FROM tenants')" 0
connects() { at staging docker compose exec -T web node -e \
  "require('net').connect({port:$2,host:'$1',timeout:3000}).on('connect',()=>process.exit(0)).on('timeout',()=>process.exit(1)).on('error',()=>process.exit(1))"; }
connects db 5432 || die "Staging erreicht die eigene Datenbank nicht"
for service in db:5432 web:3000; do
  for ip in $(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$(at app docker compose ps -q "${service%:*}")"); do
    ! connects "$ip" "${service#*:}" || die "Staging erreicht ${service%:*} der Produktion"
  done
done
ok "Staging erreicht weder Datenbank noch App der Produktion"
docker_api() { (cd proxy && docker compose exec -T caddy wget -qO- "http://docker:2375/$1") 2>&1 || true; }
grep -q '"Id"' <<<"$(docker_api containers/json)" || die "Caddy sieht die Container nicht"
for path in "containers/$(at app docker compose ps -q web)/json" images/json; do
  grep -q 403 <<<"$(docker_api "$path")" || die "Caddy darf bei Docker mehr als nötig: $path"
done
ok "Caddy sieht keine Umgebungsvariablen anderer Container"

step "Backup"
docker run -d --name malerhub-test-ping --network app_egress --network-alias ping --entrypoint node "malerhub:$first" \
  -e "require('http').createServer((q,r)=>{console.log(q.url);r.end()}).listen(8080)" >/dev/null
pings() { docker logs malerhub-test-ping 2>&1; }
wait_ping() { for _ in $(seq 60); do [ "$(pings | tail -1)" != "$1" ] || { ok "Alarm-Adresse bekommt $1"; return; }; sleep 1; done; die "Ping $1 fehlt (zuletzt: $(pings | tail -1))"; }
# Ein anderer Pfad als /local gilt dem Skript als externer Speicher.
env_set app BACKUP_REPOSITORY /local/extern
env_set app BACKUP_PING_URL http://ping:8080/ping
at app docker compose up -d
wait_ping /ping
backup backup.sh now
backup backup.sh test | tee "$work/out"
grep -q "Probe-Wiederherstellung erfolgreich" "$work/out" || die "Probe fehlt"
sql app "CREATE POLICY neuer_als_das_backup ON tenants USING (false)"
refused "Probe mit unvollständigem Backup" backup backup.sh test
grep -q "PROBE-WIEDERHERSTELLUNG GESCHEITERT" "$work/out" || { cat "$work/out"; die "Die Probe nennt den Unterschied nicht"; }
sql app "DROP POLICY neuer_als_das_backup ON tenants"
expect "Andere Instanz am selben Speicher sieht diese Backups nicht" "$(backup env BACKUP_HOST=andere backup.sh latest)" ""
backup env BACKUP_HOST=andere backup.sh now
foreign="$(backup env BACKUP_HOST=andere backup.sh latest)"
[ -n "$foreign" ] || die "Die andere Instanz hat kein Backup"
loop_once
in_out "Pause 3600" "kein Stundentakt nach einem Erfolg"
if grep -q "Probe-Wiederherstellung" "$work/out"; then die "Probe läuft bei jedem Backup"; fi
wait_ping /ping
# Ohne externen Speicher: Alarm, sonst alles wie immer, auch die Probe.
loop_once RESTIC_REPOSITORY=/local
in_out "Es liegt nur auf diesem Server" "kein Hinweis auf den fehlenden Speicher"
in_out "Probe-Wiederherstellung erfolgreich" "keine Probe des lokalen Backups"
in_out "Pause 3600" "kein Stundentakt ohne externen Speicher"
wait_ping /ping/fail
loop_once
in_out "Probe-Wiederherstellung erfolgreich" "keine neue Probe nach dem Wechsel des Speichers"
wait_ping /ping
loop_once PGHOST=nirgends
in_out "Pause 300" "kein schneller neuer Versuch nach einem Fehler"
ok "Takt der Backups"
loop_once DISK_LIMIT=0
in_out "PLATTE ZU" "keine Warnung bei voller Platte"
wait_ping /ping/fail
# Tang-Server weg: kein Neustart, dafür Alarm, bis er wieder antwortet.
printf '#!/bin/sh\necho "Tang fehlt."\nexit 1\n' >encrypt.sh
refused "Neustart ohne Tang-Server" ./malerhub reboot-if-needed
loop_once
in_out "NEUSTART NICHT MÖGLICH: Tang fehlt" "kein Alarm ohne Tang-Server"
printf '#!/bin/sh\nexit 0\n' >encrypt.sh
./malerhub reboot-if-needed >/dev/null
loop_once
in_out "Backup fertig" "kein Backup"
if grep -q "NEUSTART" "$work/out"; then die "Alarm bleibt nach Rückkehr des Tang-Servers"; fi
git checkout -q encrypt.sh
ok "Alarm bei fehlendem Tang-Server"
refused "Probe ohne Produktions-Datenbank" backup env PGHOST=nirgends backup.sh test
timeout 30 docker compose --project-directory "$MALERHUB_INSTANCES/app" exec -T backup backup.sh list >/dev/null || die "Die abgebrochene Probe blockiert weitere Backups"
ok "Abgebrochene Probe blockiert nichts"

step "Aktualisieren"
second="$(commit_on main '# zweiter Stand')"
echo 'export MALERHUB_VERSION = von-hand' >>"$MALERHUB_INSTANCES/staging/.env"
./malerhub deploy staging
expect "Staging hat den neuen Stand" "$(version staging)" "$second"
expect "Produktion bleibt" "$(version app)" "$first"
echo "$second" >"$work/red"
refused "Produktion ohne grüne CI" ./malerhub deploy app staging
# Andere Schreibweisen, die Compose genauso versteht, dürfen die Prüfungen nicht abschalten.
cp "$MALERHUB_INSTANCES/app/.env" "$work/env"
for value in "'production'" '"production"' 'production \# Produktivsystem'; do
  env_set app MALERHUB_ENVIRONMENT "$value"
  refused "Produktion ohne grüne CI ($value)" ./malerhub deploy app staging
  in_out "nicht (oder noch nicht) grün" "falscher Grund"
  refused "Zweite Produktion ($value)" ./malerhub new "zwei.$domain" --production
  in_out "schon eine Produktion" "falscher Grund"
done
refused "Umgebung aus der Shell" env MALERHUB_ENVIRONMENT=staging COMPOSE_ENV_FILES=/dev/null ./malerhub deploy app staging
in_out "nicht (oder noch nicht) grün" "falscher Grund"
for value in Production ""; do
  env_set app MALERHUB_ENVIRONMENT "$value"
  refused "Unbekannte Umgebung ($value)" ./malerhub deploy app staging
  in_out "muss production oder staging sein" "falscher Grund"
done
cat "$work/env" >"$MALERHUB_INSTANCES/app/.env"
echo "KAPUTT='" >>"$MALERHUB_INSTANCES/app/.env"
refused "Unlesbare .env" ./malerhub deploy app staging
cat "$work/env" >"$MALERHUB_INSTANCES/app/.env" # sofort zurück, sonst kann der Test nach einem Fehler nicht aufräumen
in_out "ist nicht lesbar" "falscher Grund"
expect "Produktion bleibt" "$(version app)" "$first"
mkdir "$MALERHUB_INSTANCES/kopie"
sed "s/^MALERHUB_DOMAIN=.*/MALERHUB_DOMAIN=kopie.$domain/; s/^MALERHUB_ENVIRONMENT=.*/MALERHUB_ENVIRONMENT=staging/" "$work/env" >"$MALERHUB_INSTANCES/kopie/.env"
refused "Kopie mit der Provider-Adresse der Produktion" ./malerhub new "kopie.$domain"
in_out "Die Adresse provider.$domain steht auch in" "falscher Grund"
rm -r "$MALERHUB_INSTANCES/kopie"
: >"$work/red"
# Die SSH-Verbindung bricht mitten im Befehl ab.
setsid ./malerhub deploy app staging >/dev/null 2>&1 &
sleep 2
kill -HUP -- "-$!"
wait_version app "$second"
flock -w 60 "$MALERHUB_INSTANCES/.lock" true
expect "Läuft trotz Verbindungsabbruch zu Ende" "$(version app)" "$second"
expect "Serverdateien gehören zum Stand der Produktion" "$(git rev-parse HEAD)" "$second"
./malerhub deploy app "$first"
expect "Zurück zum vorherigen Stand" "$(version app)" "$first"
expect "Serverdateien ebenso" "$(git rev-parse HEAD)" "$first"
# Abbruch zwischen Eintragen und Start: Es zählt, was läuft.
env_set app MALERHUB_VERSION "$second"
./malerhub deploy app "$second" | tee "$work/out"
grep -q "malerhub deploy app $first" "$work/out" || die "Der Rückweg nennt nicht den Stand, der lief"
expect "Wieder der neue Stand" "$(version app)" "$second"

# Der Rückweg geht auch ohne GitHub und Backup-Speicher, und nur dieser.
cp "$MALERHUB_INSTANCES/app/.env" "$work/env"
env_set app BACKUP_PASSWORD falsch
at app docker compose up -d
echo "$first" >"$work/red"
mv "$work/github.git" "$work/weg.git"
refused "Anderer Stand ohne Backup" ./malerhub deploy app "$second"
./malerhub deploy app "$first" 2>&1 | grep "ACHTUNG: Kein Backup" || die "kein Hinweis auf das fehlende Backup"
expect "Rückweg ohne GitHub und Backup" "$(version app)" "$first"
mv "$work/weg.git" "$work/github.git"
: >"$work/red"
cat "$work/env" >"$MALERHUB_INSTANCES/app/.env"
at app docker compose up -d
wait_version app "$second"
expect "Wieder der neue Stand" "$(version app)" "$second"

step "Testinstanz je Branch"
trial="$(commit_on feature/x 'x-versuch: true' compose.yaml)"
# Neue und geänderte Instanzen dürfen die Produktion nicht unterbrechen.
(while [ -d "$work" ] && [ ! -e "$work/genug" ]; do code="$(url "app.$domain" /api/health)"; [ "$code" = 200 ] || echo "$code"; sleep 0.2; done) >"$work/ausfall" &
watch=$!
./malerhub new "feature-x.$domain" feature/x >/dev/null
expect "Eigene Instanz für den Branch" "$(version feature-x)" "$trial"
grep -q x-versuch "$MALERHUB_INSTANCES/feature-x/compose.yaml" || die "Die Compose-Datei stammt nicht aus dem Branch"
expect "Provider-Seite des Branches" "$(url "provider-feature-x.$domain" /provider/anmelden)" 200
trial="$(commit_on feature-x '# Branch heißt wie die Instanz')"
./malerhub deploy feature-x feature-x
expect "Branch mit dem Namen der Instanz" "$(version feature-x)" "$trial"
refused "Branch in der Produktion" ./malerhub deploy app feature-x
# Ohne malerhub: Stand eintragen, starten.
trial="$(commit_on feature/x '# weiter')"
./malerhub build feature/x
env_set feature-x MALERHUB_VERSION feature-x
at feature-x docker compose up -d --wait web
expect "Stand in der .env geändert, docker compose up -d" "$(version feature-x)" "$trial"
# Selbst gebaut aus einem Ordner mit dem Code
env_set feature-x MALERHUB_VERSION eigenbau
printf 'COMPOSE_FILE=compose.yaml:%s/compose.build.yaml\nMALERHUB_SOURCE=%s/dev\n' "$PWD" "$work" >>"$MALERHUB_INSTANCES/feature-x/.env"
at feature-x docker compose build -q
at feature-x docker compose up -d --wait web
expect "Selbst gebaut" "$(version feature-x)" eigenbau
commit_on kaputt 'CMD ["node", "-e", "process.exit(1)"]' >/dev/null
refused "Kaputter Stand nach selbst gebautem" ./malerhub deploy feature-x kaputt
expect "Der selbst gebaute läuft wieder" "$(version feature-x)" eigenbau
touch "$work/genug"
wait "$watch"
expect "Produktion war durchgehend erreichbar" "$(cat "$work/ausfall")" ""
# Von Hand kopierte .env: Die Adresse der Produktion darf nicht zweimal vorkommen.
cp "$MALERHUB_INSTANCES/feature-x/.env" "$work/env"
env_set feature-x MALERHUB_DOMAIN "app.$domain"
refused "Doppelte Adresse" ./malerhub deploy app
env_set feature-x MALERHUB_DOMAIN "'app.$domain'"
refused "Doppelte Adresse in Anführungszeichen" ./malerhub deploy app
in_out "Jede Adresse darf nur in einer Instanz stehen" "falscher Grund"
cat "$work/env" >"$MALERHUB_INSTANCES/feature-x/.env"
# Abgebrochen: eingetragen ist ein anderer Stand, als läuft. Die Wartung liefert ihn nicht nebenbei aus.
env_set feature-x MALERHUB_VERSION "$first"
refused "Wartung mit nicht gestartetem Stand" ./malerhub maintenance
expect "Stand unverändert" "$(version feature-x)" eigenbau
at feature-x docker compose down 2>/dev/null
./malerhub maintenance
expect "Gestoppte Instanz bleibt aus" "$(at feature-x docker compose ps -q)" ""
at feature-x docker compose --profile backup down -v 2>/dev/null
rm -r "$MALERHUB_INSTANCES/feature-x"
expect "Andere Instanzen bleiben" "$(version app)$(version staging)" "$second$second"

step "Kaputte Stände"
between="$(commit_on main '# Zwischenstand')"
echo '# von Hand geändert' >>Dockerfile
refused "Produktion bei von Hand geänderten Serverdateien" ./malerhub deploy app
git checkout -q Dockerfile
echo '# von Hand geändert' >>"$MALERHUB_INSTANCES/staging/compose.yaml"
./malerhub deploy staging 2>&1 | grep "ACHTUNG: compose.yaml war von Hand geändert" || die "Geänderte Compose-Datei ohne Hinweis ersetzt"
expect "Staging hat den Zwischenstand" "$(version staging)" "$between"
main_to "$second"
commit_on main 'COPY --from=build /repo/package.json /tools/scripts/setup.mjs' >/dev/null
for name in staging app; do
  refused "Scheiternde Datenbank-Anpassung ($name)" ./malerhub deploy "$name"
  grep -q "Es läuft wieder der vorherige Stand" "$work/out" || die "Der alte Stand läuft nicht"
done
main_to "$second"
broken="$(commit_on main 'CMD ["node", "-e", "process.exit(1)"]')"
refused "App, die nicht startet" ./malerhub deploy app
expect "Produktion läuft weiter" "$(version app)" "$second"
expect "Serverdateien bleiben" "$(git rev-parse HEAD)" "$second"
expect "Eingetragen ist, was läuft" "$(sed -n 's/^MALERHUB_VERSION=//p' "$MALERHUB_INSTANCES/app/.env")" "$second"
# Abgebrochen, nachdem der kaputte Stand die App schon ersetzt hatte: Rückweg ist der letzte gesunde, nicht der kaputte.
previous_before="$(sed -n 's/^MALERHUB_PREVIOUS=//p' "$MALERHUB_INSTANCES/app/.env")"
env_set app MALERHUB_VERSION "$broken"
env_set app MALERHUB_PREVIOUS "$second"
git checkout -q --detach "$broken"
at app docker compose up -d web
sleep 3
refused "Kaputter Stand nach einem Abbruch noch einmal" ./malerhub deploy app
grep -q "Es läuft wieder der vorherige Stand" "$work/out" || die "Der alte Stand läuft nicht"
expect "Produktion läuft wieder" "$(version app)" "$second"
expect "Serverdateien ebenso" "$(git rev-parse HEAD)" "$second"
env_set app MALERHUB_PREVIOUS "$previous_before"
main_to "$second"
refused "Stand, der nicht mehr zu main gehört" ./malerhub deploy app "$broken"

step "Wiederherstellen"
damage() { sql app "SET client_min_messages = error; UPDATE tenants SET name = 'beschädigt'; DROP SCHEMA drizzle CASCADE"; }
tenant() { sql app 'SELECT name FROM tenants'; }
newest() { backup backup.sh latest; }
damage
./malerhub restore app
expect "Neuestes Backup eingespielt" "$(tenant)" Testbetrieb
good="$(newest)"
damage
refused "Unbekanntes Backup" ./malerhub restore app deadbeef
expect "Datenbank unverändert" "$(tenant)" beschädigt
refused "Backup einer anderen Instanz" ./malerhub restore app "$foreign"
in_out "Das Backup $foreign gibt es für" "falscher Grund"
expect "Datenbank unverändert" "$(tenant)" beschädigt
# Das zweite Umbenennen scheitert in der echten Datenbank, weil es den Namen schon gibt.
# shellcheck disable=SC2016 # läuft im Container
printf '#!/bin/bash\nexec /usr/local/bin/psql "${@/%%malerhub_restore RENAME TO malerhub/malerhub_restore RENAME TO postgres}"\n' >"$work/psql"
chmod 755 "$work/psql"
echo "services: { backup: { volumes: ['$work/psql:/usr/local/sbin/psql:ro'] } }" >"$MALERHUB_INSTANCES/app/compose.override.yaml"
refused "Fehler beim Wechsel der Datenbank" ./malerhub restore app "$good"
in_out 'database "postgres" already exists' "falscher Grund"
rm "$MALERHUB_INSTANCES/app/compose.override.yaml"
at app docker compose up -d --no-deps backup
expect "Die bisherige Datenbank heißt weiter malerhub" "$(tenant)" beschädigt
expect "Die App läuft damit" "$(version app)" "$second"
# Die Schleife sichert inzwischen den Schaden: Das neueste Backup hilft nicht mehr, ein älteres schon.
for _ in $(seq 60); do [ "$(newest)" = "$good" ] || break; sleep 1; done
refused "Neuestes Backup mit demselben Schaden" ./malerhub restore app
./malerhub restore app "$good"
expect "Älteres Backup eingespielt" "$(tenant)" Testbetrieb
# Abbruch direkt nach dem Tausch: Die Meldung stimmt, und das nächste Backup löscht die bisherige Datenbank.
damage
# shellcheck disable=SC2016 # läuft im Container
printf '#!/bin/bash\n/usr/local/bin/psql "$@" || exit\ncase "$*" in *"malerhub_restore RENAME TO malerhub"*) kill -9 "$PPID" ;; esac\n' >"$work/psql"
echo "services: { backup: { volumes: ['$work/psql:/usr/local/sbin/psql:ro'] } }" >"$MALERHUB_INSTANCES/app/compose.override.yaml"
./malerhub restore app "$good" >"$work/out" 2>&1 || { cat "$work/out"; die "Abbruch nach dem Tausch gilt als gescheitert"; }
rm "$MALERHUB_INSTANCES/app/compose.override.yaml"
at app docker compose up -d --no-deps backup
in_out "das Backup war aber schon vollständig eingespielt" "kein Hinweis auf den Abbruch"
expect "Backup trotz Abbruch eingespielt" "$(tenant)" Testbetrieb
backup backup.sh now
expect "Keine Reste neben der Datenbank" "$(sql app "SELECT string_agg(datname, ' ' ORDER BY datname) FROM pg_database WHERE NOT datistemplate")" "malerhub postgres"
expect "Produktion läuft" "$(version app)" "$second"

step "Server verloren: gesicherte .env, sonst nichts"
at app docker compose down 2>/dev/null
docker volume rm app_db app_fotos >/dev/null # app_backup steht hier für den Speicher beim anderen Anbieter
find "$MALERHUB_INSTANCES/app" -type f ! -name .env -delete
refused "Gesicherte .env der Produktion ohne --production" ./malerhub new "app.$domain"
in_out "passt nicht zum Aufruf" "falscher Grund"
refused "Gesicherte .env mit anderer Adresse" ./malerhub new "app.anders.$domain" --production
./malerhub new "app.$domain" --production >/dev/null
expect "Neue, leere Datenbank" "$(sql app 'SELECT count(*) FROM tenants')" 0
./malerhub restore app
expect "Daten sind zurück" "$(tenant)" Testbetrieb
expect "Produktion läuft" "$(version app)" "$second"

step "Backup scheitert"
cp "$MALERHUB_INSTANCES/app/.env" "$work/env"
env_set app BACKUP_PASSWORD falsch
at app docker compose up -d
wait_ping /ping/fail
(cd "$work/dev" && git checkout -q -B main origin/main && sed -i 's/^\theader -Server$/\theader -Server\n\theader X-Test dritter/' server/proxy/Caddyfile)
third="$(commit_on_current main '# dritter Stand')"
refused "Neuer Stand ohne Backup" ./malerhub deploy app
expect "Produktion bleibt" "$(version app)" "$second"
cat "$work/env" >"$MALERHUB_INSTANCES/app/.env"
at app docker compose up -d

step "Provider, Demo, Wartung"
sql app "INSERT INTO operator_passkeys (operator_id, public_key, credential_id, counter, device_type, backed_up)
  SELECT id, 'x', 'x', 0, 'singleDevice', false FROM operators"
at app docker compose run --rm -T setup link >"$work/out"
grep -q "/provider/einladung#" "$work/out" || die "kein neuer Link"
expect "Altes Gerät gesperrt" "$(sql app 'SELECT count(*) FROM operator_passkeys')" 0
at app docker compose run --rm -T tool operator --list >"$work/out"
grep -q Provider "$work/out" || die "Provider-Skripte laufen nicht"
ENTRA_CLIENT_SECRET="test" at app docker compose run --rm -T tool configure-entra --tenant testbetrieb \
  --directory-id 11111111-1111-4111-8111-111111111111 --client-id test >"$work/out" || { cat "$work/out"; die "Microsoft-Anmeldung einrichten"; }
ok "Provider-Skripte laufen"
at staging docker compose run --rm -T demo >/dev/null
for text in 6 7 8 9; do commit_on "alt$text" "# $text" >/dev/null; ./malerhub build "alt$text" >/dev/null; done
./malerhub deploy staging "$second"
docker image inspect "malerhub:$(sed -n 's/^MALERHUB_PREVIOUS=//p' "$MALERHUB_INSTANCES/app/.env")" >/dev/null || die "Das Image für den Rückweg ist gelöscht"
! docker image inspect "malerhub:$trial" >/dev/null 2>&1 || die "Alte Images bleiben liegen"
for text in 7 8 9; do
  docker image inspect "malerhub:$(git rev-parse "origin/alt$text")" >/dev/null || die "Zuletzt gebautes Image ist gelöscht"
done
ok "Aufräumen behält den Rückweg"
[ "$(sql staging 'SELECT count(*) FROM tenants')" -gt 0 ] || die "keine Demo-Daten"
refused "Demo-Daten in der Produktion" at app docker compose run --rm -T demo
expect "Produktion unverändert" "$(sql app 'SELECT count(*) FROM tenants')" 1
./malerhub maintenance
./malerhub deploy app
expect "Nach der Wartung" "$(version app)" "$third"
caddy_header() { url "app.$domain" /api/health >/dev/null; grep -qi '^x-test: dritter' "$work/headers"; }
for _ in $(seq 60); do ! caddy_header || break; sleep 1; done
caddy_header || die "Caddy übernimmt die neue Fassung nicht"
ok "Caddy übernimmt die neue Fassung"

step "Neustart des Servers: App ist vor der Datenbank bereit"
at app docker compose stop web db
since="$(date +%s)"
docker start "$(at app docker compose ps -aq web)" >/dev/null
sleep 6
at app docker compose start db
for _ in $(seq 40); do at app docker compose logs --since "$since" web >"$work/out" 2>&1; ! grep -q "Jobs: gestartet" "$work/out" || break; sleep 1; done
grep -q "Jobs: gestartet" "$work/out" || { cat "$work/out"; die "Hintergrund-Jobs starten nicht"; }
ok "Hintergrund-Jobs starten, sobald die Datenbank da ist"
expect "Produktion läuft" "$(version app)" "$third"

step "Alles bestanden"
