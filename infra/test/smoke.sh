#!/usr/bin/env bash
# Infra-Smoke-Test: baut die Produktions-Images, startet den Stack mit einer S3-Attrappe und prüft
#   Rollen/RLS, Betreiber-Skripte, Anmeldung, Import-API, Caddy (HTTPS, HSTS), WAL-Archiv + Backup,
#   pg_dump, den Restore-Test (PITR), eine Notfall-Wiederherstellung auf einen Restore-Punkt und
#   unabhängige Instanzen hinter einem Proxy (ADR 0036): Staging allein, Produktion dazu, Staging weg,
#   Demo dazu. Die Produktion muss dabei durchgehend erreichbar bleiben.
# Nutzt dieselben Skripte wie der Server (infra/scripts/*.sh) über COMPOSE_*-Variablen.
# Lokal und in CI (.github/workflows/infra.yml). Braucht Docker mit Compose, openssl und jq.
#   infra/test/smoke.sh            # räumt am Ende auf
#   KEEP=1 infra/test/smoke.sh     # Stack zum Nachsehen stehen lassen
#   SMOKE_COMPOSE_EXTRA=test/compose.ci.yaml   # weitere Compose-Datei (CI: Build-Cache)
#   SMOKE_PROXY_EXTRA=/pfad/datei.yaml          # dasselbe für den Proxy (z. B. Rechner ohne IPv6)
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=SCRIPTDIR/../postgres/bin/mh-roles.sh
. postgres/bin/mh-roles.sh
TEST_TMP="$(mktemp -d)"
export TEST_TMP
export COMPOSE_PROJECT_NAME=malerhub-smoke
export COMPOSE_FILE=compose.yaml:test/compose.test.yaml${SMOKE_COMPOSE_EXTRA:+:$SMOKE_COMPOSE_EXTRA}
export COMPOSE_ENV_FILES="$TEST_TMP/env"
# Für check-config.sh, ohne infra/app.env anzulegen (test/compose.test.yaml).
TEST_DATA_ENCRYPTION_KEY="$(openssl rand -base64 32)"
export TEST_DATA_ENCRYPTION_KEY

step() { printf '\n==> %s\n' "$*"; }
die() { echo "SMOKE-TEST FEHLGESCHLAGEN: $*" >&2; exit 1; }
# Weitere Instanz auf demselben Host, wie auf dem Server: nur eine andere .env.
instance() { # instance <staging|demo> <compose-argumente>
  local name="$1"
  shift
  COMPOSE_PROJECT_NAME="malerhub-smoke-$name" COMPOSE_ENV_FILES="$TEST_TMP/env-$name" \
    COMPOSE_FILE="compose.yaml${SMOKE_COMPOSE_EXTRA:+:$SMOKE_COMPOSE_EXTRA}" docker compose "$@"
}
proxy_env() {
  COMPOSE_PROJECT_NAME=malerhub-smoke-proxy COMPOSE_ENV_FILES="$TEST_TMP/env-proxy" PROXY_SITES_DIR="$TEST_TMP/sites" \
    COMPOSE_FILE="$PWD/proxy/compose.yaml:$TEST_TMP/sites/networks.yaml:$PWD/test/compose.proxy.yaml${SMOKE_PROXY_EXTRA:+:$SMOKE_PROXY_EXTRA}" "$@"
}
proxy() { proxy_env proxy/proxy.sh "$@"; }
cleanup() {
  [ -z "${watch_pid:-}" ] || kill "$watch_pid" 2>/dev/null || true
  if [ "${KEEP:-0}" != "1" ]; then
    for name in staging demo; do
      [ ! -f "$TEST_TMP/env-$name" ] || instance "$name" --profile demo down -v --remove-orphans >/dev/null 2>&1 || true
    done
    docker compose down -v --remove-orphans >/dev/null 2>&1 || true
    proxy_env docker compose down -v >/dev/null 2>&1 || true
    docker network rm malerhub-smoke-proxy malerhub-smoke-staging-proxy malerhub-smoke-demo-proxy >/dev/null 2>&1 || true
    docker run --rm -v "$TEST_TMP:/t" alpine:3 rm -rf /t/s3 /t/reports >/dev/null 2>&1 || true
    rm -rf "${TEST_TMP:?}"
  else
    echo "Stack bleibt stehen (Projekt $COMPOSE_PROJECT_NAME, Dateien $TEST_TMP)."
  fi
}
trap cleanup EXIT

step "Test-CA, S3-Zertifikat und Secrets erzeugen"
mkdir -p "$TEST_TMP/ca" "$TEST_TMP/s3/backups" "$TEST_TMP/s3/dumps" "$TEST_TMP/reports"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=MalerHub Test-CA" \
  -keyout "$TEST_TMP/ca/ca.key" -out "$TEST_TMP/ca/ca.crt" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=s3.test" -keyout "$TEST_TMP/ca/s3.key" -out "$TEST_TMP/ca/s3.csr" 2>/dev/null
openssl x509 -req -in "$TEST_TMP/ca/s3.csr" -CA "$TEST_TMP/ca/ca.crt" -CAkey "$TEST_TMP/ca/ca.key" -CAcreateserial \
  -days 2 -extfile <(printf 'subjectAltName=DNS:s3.test,DNS:backups.s3.test,DNS:dumps.s3.test') \
  -out "$TEST_TMP/ca/s3.crt" 2>/dev/null
chmod 644 "$TEST_TMP/ca/"*

rnd() { openssl rand -hex 16; }
owner_pw="$(rnd)"
login_pw="$(rnd)"
s3_secret="$(rnd)"
cat >"$TEST_TMP/env" <<ENV
MALERHUB_ENVIRONMENT=production
BACKUPS=on
MALERHUB_DOMAIN=localhost
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
NODE_IMAGE=${NODE_IMAGE:-node:22-bookworm-slim}
MALERHUB_DB=malerhub
POSTGRES_PASSWORD=$(rnd)
APP_OWNER_PASSWORD=$owner_pw
APP_LOGIN_PASSWORD=$login_pw
BACKUP_S3_ENDPOINT=s3.test
BACKUP_S3_REGION=region-1
BACKUP_S3_BUCKET=backups
BACKUP_S3_ACCESS_KEY=smoketest
BACKUP_S3_SECRET_KEY=$s3_secret
BACKUP_S3_URI_STYLE=path
BACKUP_CIPHER_PASS=$(rnd)
DUMP_S3_ENDPOINT=s3.test
DUMP_S3_REGION=region-1
DUMP_S3_BUCKET=dumps
DUMP_S3_ACCESS_KEY=smoketest
DUMP_S3_SECRET_KEY=$s3_secret
DUMP_S3_FORCE_PATH_STYLE=true
DUMP_AGE_RECIPIENT=folgt
DUMP_AGE_IDENTITY_FILE=$TEST_TMP/age-identity.txt
RESTORE_REPORT_DIR=$TEST_TMP/reports
ENV

# Adressen bleiben wie in der App eingestellt, verbunden wird mit den Test-Ports.
local_curl() {
  local host args=()
  for host in localhost staging.localhost demo.localhost fremd.localhost; do
    args+=(--connect-to "$host:443:127.0.0.1:18443" --connect-to "$host:80:127.0.0.1:18080")
  done
  curl "${args[@]}" "$@"
}
https() { local_curl -sS --cacert "$TEST_TMP/caddy-root.crt" "$@"; }
# Caddy prüft seine Ziele alle 10 s und bemerkt eine neue Instanz erst dann (deploy.sh wartet ebenso).
wait_for() { # wait_for <host>
  # Die Test-CA legt Caddy mit der ersten Adresse an. Nur einmal holen, die Dauerabfrage unten liest sie mit.
  [ -s "$TEST_TMP/caddy-root.crt" ] ||
    proxy_env docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$TEST_TMP/caddy-root.crt"
  for _ in $(seq 1 30); do https -f -m 5 -o /dev/null "https://$1/api/health" 2>/dev/null && return 0; sleep 2; done
  proxy_env docker compose logs --tail 20
  die "$1 ist über den Proxy nicht erreichbar"
}
health() { https -m 5 "https://$1/api/health" | jq -r "$2"; }
start_instance() { # start_instance <staging|demo>: aus der Vorlage, nur .env und Adresse unterscheiden sich
  local name="$1"
  sed -e "s/^\(BETTER_AUTH_SECRET\|[A-Z_]*_PASSWORD\)=$/\1=$(openssl rand -hex 32)/" \
    -e "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=malerhub-smoke-$name/" \
    -e "s/^MALERHUB_DOMAIN=.*/MALERHUB_DOMAIN=$name.localhost/" staging.env.example >"$TEST_TMP/env-$name"
  printf 'NODE_IMAGE=%s\n' "${NODE_IMAGE:-node:22-bookworm-slim}" >>"$TEST_TMP/env-$name"
  proxy add "malerhub-smoke-$name" "$name.localhost" --noindex
  MALERHUB_COMMIT="commit-$name" instance "$name" --profile tools --profile demo build >/dev/null
  instance "$name" up -d --wait --wait-timeout 180 || { instance "$name" logs --tail 50; die "$name startet nicht"; }
  instance "$name" exec -T postgres mh-db-roles
  instance "$name" run --rm --no-deps migrate
  instance "$name" run --rm --no-deps demo
  wait_for "$name.localhost"
}

step "Proxy allein starten (infra/proxy)"
echo "ACME_EMAIL=test@example.invalid" >"$TEST_TMP/env-proxy"
# Der Test nutzt eigene Ports (compose.proxy.yaml). Die echten hier extra prüfen.
ports="$(COMPOSE_ENV_FILES="$TEST_TMP/env-proxy" COMPOSE_FILE=proxy/compose.yaml docker compose config --format json |
  jq -r '[.services.caddy.ports[] | "\(.published):\(.target)/\(.protocol)"] | sort | join(" ")')"
[ "$ports" = "443:443/tcp 443:443/udp 80:80/tcp" ] || die "Proxy veröffentlicht unerwartete Ports: $ports"
proxy up

step "Staging allein, ohne Produktion"
proxy add malerhub-smoke-staging "nicht gültig" 2>/dev/null && die "Proxy nimmt eine ungültige Domain an"
start_instance staging
[ "$(health staging.localhost '"\(.status) \(.version) \(.instance)"')" = "ok commit-staging malerhub-smoke-staging" ] ||
  die "Staging: Commit oder Instanz fehlt im Health-Check (deploy.sh braucht beides)"
headers="$(https -D - -o /dev/null https://staging.localhost/api/health)"
grep -qi '^x-robots-tag: noindex' <<<"$headers" || die "Staging ohne noindex"

step "Produktion auf demselben Host ergänzen"
docker compose config --quiet
proxy add malerhub-smoke localhost --custom-domains
proxy add malerhub-smoke-staging staging.localhost --noindex --custom-domains 2>/dev/null &&
  die "Proxy erlaubt eigene Adressen der Betriebe für zwei Instanzen"
docker compose --profile tools build >/dev/null
# Schlüsselpaar für die Dumps mit dem gebauten Image (age ist dort installiert).
docker compose run --rm --no-deps -T --entrypoint age-keygen backup >"$TEST_TMP/age-identity.txt" 2>/dev/null
chmod 644 "$TEST_TMP/age-identity.txt" # Container-User postgres muss lesen können (nur Test)
sed -i "s/^DUMP_AGE_RECIPIENT=.*/DUMP_AGE_RECIPIENT=$(grep -o 'age1[0-9a-z]*' "$TEST_TMP/age-identity.txt")/" "$TEST_TMP/env"
docker compose up -d --wait --wait-timeout 180 || { docker compose logs --tail 50; die "Stack startet nicht"; }

scripts/check-config.sh

step "Rollen-Skript (vor jeder Migration) und Migrationen (Owner-Rolle)"
docker compose exec -T postgres mh-db-roles
# Ohne Wiederholung (anders als deploy.sh), damit ein sporadischer Abbruch hier sichtbar bleibt.
docker compose run --rm --no-deps migrate ||
  { docker compose logs --no-log-prefix --tail 40 postgres | grep -v "P00"; die "Migrationen fehlgeschlagen"; }

sql() { # sql <rolle> <passwort> <sql>
  docker compose exec -T -e PGPASSWORD="$2" postgres psql -X -qAt -h 127.0.0.1 -U "$1" -d malerhub -v ON_ERROR_STOP=1 -c "$3"
}
owner_sql() { sql app_owner "$owner_pw" "$1"; }
login_sql() { sql app_login "$login_pw" "$1"; }

step "Rollen und RLS"
owner_sql "insert into tenants (slug, name) values ('test-a', 'Testbetrieb A')"
[ "$(owner_sql 'select count(*) from tenants')" = "1" ] || die "Owner (BYPASSRLS) sieht Mandanten nicht"
login_sql 'select count(*) from tenants' 2>/dev/null && die "App-Login hat ohne SET ROLE Leserechte"
[ "$(login_sql 'set role app_user; select count(*) from tenants')" = "0" ] || die "app_user ohne Kontext sieht Mandanten"
login_sql "set role app_user; insert into tenants (slug, name) values ('x', 'x')" 2>/dev/null && die "App-Login darf Mandanten anlegen"
roles="$(IFS=,; echo "${APP_ROLES[*]}")"
[ "$(login_sql "select not r.rolsuper and not r.rolbypassrls
    and (select bool_and(pg_has_role(x, 'SET') and not pg_has_role(x, 'USAGE')) from unnest('{$roles}'::text[]) x)
  from pg_roles r where r.rolname = current_user")" = "t" ] ||
  die "app_login: Superuser/BYPASSRLS oder Rollen ($roles) nicht nur per SET ROLE erreichbar"

step "Betreiber-Skripte (infra/scripts/tool.sh): Einladungslink, API-Schlüssel für den Sync"
link="$(scripts/tool.sh invite --tenant test-a --new-admin "Erste Admin")"
grep -q '^https://localhost/' <<<"$link" || die "kein Einladungslink: $link"
import_key="$(scripts/tool.sh import-key --tenant test-a --create "Smoke" | grep -o 'mh_imp_[A-Za-z0-9_-]*' | head -n 1)"
[ -n "$import_key" ] || die "kein Import-Schlüssel erzeugt"

step "Caddy: HTTPS, HSTS, CSP, Health, Umleitung"
wait_for localhost
headers="$(https -D - -o "$TEST_TMP/health.json" https://localhost/api/health)"
grep -q '"status":"ok"' "$TEST_TMP/health.json" || die "Health-Check nicht ok: $(cat "$TEST_TMP/health.json")"
grep -qi '^strict-transport-security: max-age=63072000' <<<"$headers" || die "HSTS fehlt"
grep -qi '^content-security-policy:' <<<"$headers" || die "CSP fehlt"
grep -qi '^server:' <<<"$headers" && die "Server-Header sichtbar"
[ "$(local_curl -s -o /dev/null -w '%{http_code}' http://localhost/)" = "308" ] || die "HTTP leitet nicht auf HTTPS um"
grep -qi '^x-robots-tag' <<<"$headers" && die "Produktion mit noindex"
[ "$(https -o /dev/null -w '%{http_code}' 'https://localhost/api/tls/ask?domain=x')" = "404" ] || die "TLS-Freigabe von außen erreichbar"
# Unbestätigte Adresse: Caddy fragt die App (on-demand TLS) und stellt kein Zertifikat aus.
https -o /dev/null https://fremd.localhost/ 2>/dev/null && die "Zertifikat für eine unbestätigte Adresse"
[ "$(health localhost .instance)" = "malerhub-smoke" ] || die "unter der Adresse der Produktion antwortet eine andere Instanz"

step "Trennung der Instanzen"
tenants() { "$@" exec -T postgres psql -U postgres -d malerhub -qAtc "select count(*) from tenants where slug = 'muster-maler'"; }
[ "$(tenants instance staging)" = "1" ] || die "Demo-Daten fehlen auf Staging"
[ "$(tenants docker compose)" = "0" ] || die "Demo-Daten in der Produktion"
# Staging findet die App der Produktion nicht und meint mit "postgres" nur die eigene Datenbank.
resolves() { instance staging exec -T web node -e "require('dns').lookup('$1', (e) => process.exit(e ? 1 : 0))"; }
resolves malerhub-smoke-staging-web || die "Namensauflösung in Staging geht nicht, Trennungstest wäre wertlos"
resolves malerhub-smoke-web && die "Staging erreicht die App der Produktion"
in_network() { docker network inspect "$1" --format '{{range .Containers}}{{.Name}} {{end}}' | tr ' ' '\n' | sort | xargs; }
[ "$(in_network malerhub-smoke-staging-proxy)" = "malerhub-smoke-proxy-caddy-1 malerhub-smoke-staging-web-1" ] ||
  die "Im Netz von Staging hängen andere Container als Proxy und Staging-App"
out="$(MALERHUB_ENVIRONMENT=production instance staging run --rm --no-deps demo 2>&1 || true)"
grep -q "in Produktion verboten" <<<"$out" || die "Demo-Daten lassen sich mit MALERHUB_ENVIRONMENT=production laden"

step "Staging entfernen, Demo ergänzen: Produktion bleibt durchgehend erreichbar"
(while :; do
  https -f -m 5 -o /dev/null https://localhost/api/health 2>>"$TEST_TMP/watch-fehler" && echo ok >>"$TEST_TMP/watch-ok"
  sleep 0.2
done) &
watch_pid=$!
instance staging --profile demo down -v
proxy remove malerhub-smoke-staging
https -o /dev/null https://staging.localhost/ 2>/dev/null && die "Adresse von Staging antwortet noch"
start_instance demo
[ "$(health demo.localhost .instance)" = "malerhub-smoke-demo" ] || die "Demo-Instanz antwortet nicht unter ihrer Adresse"
# Neu erstellter Proxy: Netze und Adressen müssen wieder da sein (danach, weil er dabei kurz weg ist).
kill "$watch_pid"
wait "$watch_pid" 2>/dev/null || true
watch_pid=
[ ! -s "$TEST_TMP/watch-fehler" ] || { cat "$TEST_TMP/watch-fehler"; die "Produktion war zwischendurch nicht erreichbar"; }
echo "Produktion: $(wc -l <"$TEST_TMP/watch-ok") Abfragen, alle erfolgreich"
proxy_env docker compose rm -sf caddy >/dev/null 2>&1
proxy up
wait_for localhost
wait_for demo.localhost
instance demo --profile demo down -v
proxy remove malerhub-smoke-demo

step "Anmeldeschicht (auth_service per SET ROLE): Einladung einlösen beginnen"
start="$(https -H 'Content-Type: application/json' -H 'Origin: https://localhost' \
  --data "{\"token\":\"${link#*#}\"}" https://localhost/api/auth/invite/start)"
[ "$(jq -r .displayName <<<"$start" 2>/dev/null)" = "Erste Admin" ] || die "Einladung nicht einlösbar: $start"

step "Import-API (import_service per SET ROLE): Schlüssel gültig, leerer Batch abgelehnt"
import_post() {
  https -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
    --data '{}' https://localhost/api/import/winworker/v1
}
[ "$(import_post "$import_key")" = "400" ] || die "Import-API erkennt gültigen Schlüssel nicht"
[ "$(import_post "${import_key%?}x")" = "401" ] || die "Import-API nimmt falschen Schlüssel an"

step "pgBackRest: Stanza, Full-Backup (infra/scripts/backup-job.sh)"
docker compose exec -T postgres mh-backup init
scripts/backup-job.sh full

step "pg_dump an den zweiten Ort"
owner_sql "insert into tenants (slug, name) values ('test-b', 'Testbetrieb B')"
scripts/backup-job.sh dump

step "Änderung nach allen Backups (nur über WAL wiederherstellbar)"
owner_sql "insert into tenants (slug, name) values ('test-c', 'Testbetrieb C')"
docker compose exec -T postgres mh-backup check # erzwingt WAL-Wechsel und wartet auf die Archivierung

step "Restore-Test"
report="$TEST_TMP/reports/latest.json"
scripts/backup-job.sh restore-test || { cat "$TEST_TMP/reports/latest.md" 2>/dev/null; die "Restore-Test fehlgeschlagen"; }
cat "$TEST_TMP/reports/latest.md"
[ "$(jq -r '[.result, .rows.pitr.tenants, .rows.dump.tenants, .facts.dump_restore] | join(" ")' "$report")" = "ERFOLGREICH 3 2 ok" ] ||
  die "Bericht: erwartet ERFOLGREICH, PITR 3 Mandanten, Dump 2 Mandanten, Dump-Restore ok"

step "Restore-Test erkennt fehlende Backups"
docker run --rm -v "$TEST_TMP:/t" alpine:3 rm -rf /t/s3/dumps/dumps
scripts/backup-job.sh restore-test >/dev/null 2>&1 && die "Restore-Test meldet Erfolg ohne pg_dump"
[ "$(jq -r .result "$report")" = "FEHLGESCHLAGEN" ] || die "Bericht ohne pg_dump nicht als Fehler markiert"

step "Notfall-PITR auf einen Restore-Punkt (docs/backup.md, Variante A)"
docker compose exec -T postgres mh-backup restore-point smoke-vorher
owner_sql "insert into tenants (slug, name) values ('test-d', 'Testbetrieb D')"
# Realistisch: nach dem Restore-Punkt läuft noch ein Backup; restauriert wird vom Backup davor.
label="$(docker compose exec -T postgres mh-backup last-label)"
scripts/backup-job.sh diff
docker compose stop web postgres
docker compose run --rm --no-deps postgres mh-restore name smoke-vorher "$label"
docker compose up -d --wait postgres
[ "$(owner_sql 'select count(*) from tenants')" = "3" ] || die "PITR auf Restore-Punkt: falscher Stand"
docker compose exec -T postgres mh-backup check # Archivierung läuft auf dem neuen Timeline-Zweig weiter
docker compose up -d --wait

wait_for localhost

printf '\nSMOKE-TEST ERFOLGREICH\n'
