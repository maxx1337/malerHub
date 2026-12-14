#!/usr/bin/env bash
# Infra-Smoke-Test: baut die Produktions-Images, startet den Stack mit einer S3-Attrappe und prüft
#   Rollen/RLS, Caddy (HTTPS, HSTS), WAL-Archiv + Backup, pg_dump und den Restore-Test (PITR).
# Lokal und in CI (.github/workflows/infra.yml). Braucht Docker mit Compose und openssl.
#   infra/test/smoke.sh            # räumt am Ende auf
#   KEEP=1 infra/test/smoke.sh     # Stack zum Nachsehen stehen lassen
set -euo pipefail

cd "$(dirname "$0")/.."
TEST_TMP="$(mktemp -d)"
export TEST_TMP
PROJECT=malerhub-smoke
ENV_FILE="$TEST_TMP/env"
dc() { docker compose -p "$PROJECT" -f compose.yaml -f test/compose.test.yaml --env-file "$ENV_FILE" "$@"; }
step() { printf '\n==> %s\n' "$*"; }
die() { echo "SMOKE-TEST FEHLGESCHLAGEN: $*" >&2; exit 1; }
cleanup() {
  if [ "${KEEP:-0}" != "1" ]; then
    dc --profile tools down -v --remove-orphans >/dev/null 2>&1 || true
    docker run --rm -v "$TEST_TMP:/t" alpine:3 rm -rf /t/s3 /t/reports >/dev/null 2>&1 || true
    rm -rf "$TEST_TMP"
  else
    echo "Stack bleibt stehen (Projekt $PROJECT, Dateien $TEST_TMP)."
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

docker build -q -t malerhub-postgres:smoke postgres >/dev/null
age_key="$(docker run --rm --entrypoint age-keygen malerhub-postgres:smoke 2>/dev/null)"
printf '%s\n' "$age_key" >"$TEST_TMP/age-identity.txt"
chmod 644 "$TEST_TMP/age-identity.txt" # Container-User postgres muss lesen können (nur Test)
rnd() { openssl rand -hex 16; }
cat >"$ENV_FILE" <<ENV
MALERHUB_DOMAIN=localhost
ACME_EMAIL=test@example.invalid
MALERHUB_VERSION=smoke
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
NODE_IMAGE=${NODE_IMAGE:-node:22-bookworm-slim}
MALERHUB_DB=malerhub
POSTGRES_PASSWORD=$(rnd)
APP_OWNER_PASSWORD=$(rnd)
APP_LOGIN_PASSWORD=$(rnd)
BACKUP_S3_ENDPOINT=s3.test
BACKUP_S3_REGION=fsn1
BACKUP_S3_BUCKET=backups
BACKUP_S3_ACCESS_KEY=smoketest
BACKUP_S3_SECRET_KEY=$(rnd)
BACKUP_S3_URI_STYLE=path
BACKUP_CIPHER_PASS=$(rnd)
DUMP_S3_ENDPOINT=s3.test
DUMP_S3_REGION=fsn1
DUMP_S3_BUCKET=dumps
DUMP_S3_ACCESS_KEY=smoketest
DUMP_S3_SECRET_KEY=\${BACKUP_S3_SECRET_KEY}
DUMP_S3_FORCE_PATH_STYLE=true
DUMP_AGE_RECIPIENT=$(grep -o 'age1[0-9a-z]*' <<<"$age_key")
DUMP_AGE_IDENTITY_FILE=$TEST_TMP/age-identity.txt
RESTORE_REPORT_DIR=$TEST_TMP/reports
ENV

step "Stack bauen und starten"
dc --profile tools build >/dev/null
dc up -d --wait --wait-timeout 180 || { dc logs --tail 50; die "Stack startet nicht"; }

step "Migrationen (Owner-Rolle)"
# Wie deploy.sh: ein zweiter Versuch (Migrationen sind transaktional).
dc --profile tools run --rm --no-deps migrate || dc --profile tools run --rm --no-deps migrate || { dc logs --no-log-prefix --tail 40 postgres | grep -v "P00"; die "Migrationen fehlgeschlagen"; }

env_value() { sed -n "s/^$1=//p" "$ENV_FILE"; }
owner_sql() { dc exec -T -e PGPASSWORD="$(env_value APP_OWNER_PASSWORD)" postgres psql -X -qAt -h 127.0.0.1 -U app_owner -d malerhub -v ON_ERROR_STOP=1 -c "$1"; }
login_sql() { dc exec -T -e PGPASSWORD="$(env_value APP_LOGIN_PASSWORD)" postgres psql -X -qAt -h 127.0.0.1 -U app_login -d malerhub -v ON_ERROR_STOP=1 -c "$1"; }

step "Rollen-Skript ist wiederholbar (läuft bei jedem Deployment)"
dc exec -T postgres mh-db-roles

step "Rollen und RLS"
owner_sql "insert into tenants (slug, name) values ('test-a', 'Testbetrieb A')"
[ "$(owner_sql 'select count(*) from tenants')" = "1" ] || die "Owner (BYPASSRLS) sieht Mandanten nicht"
login_sql 'select count(*) from tenants' 2>/dev/null && die "App-Login hat ohne SET ROLE Leserechte"
[ "$(login_sql 'set role app_user; select count(*) from tenants')" = "0" ] || die "app_user ohne Kontext sieht Mandanten"
[ "$(login_sql "select rolsuper or rolbypassrls from pg_roles where rolname = current_user")" = "f" ] ||
  die "app_login hat Superuser/BYPASSRLS"
login_sql "set role app_user; insert into tenants (slug, name) values ('x', 'x')" 2>/dev/null && die "App-Login darf Mandanten anlegen"
for role in app_user auth_service import_service; do
  [ "$(login_sql "select pg_has_role('$role', 'SET') and not pg_has_role('$role', 'USAGE')")" = "t" ] ||
    die "app_login: $role nicht nur per SET ROLE (ohne INHERIT) erreichbar"
done

# Wie infra/scripts/tool.sh (dort mit infra/.env statt der Test-Env).
tool() { dc --profile tools run --rm -T --no-deps -w "$1" migrate /repo/node_modules/.bin/tsx "${@:2}"; }

step "Betreiber-Skripte: Einladungslink (erster Admin), API-Schlüssel für den Sync"
link="$(tool /repo/packages/auth scripts/create-invite.ts --tenant test-a --new-admin "Erste Admin")"
grep -q '^https://localhost/' <<<"$link" || die "kein Einladungslink: $link"
import_key="$(tool /repo/packages/db scripts/import-key.ts --tenant test-a --create "Smoke" | grep -o 'mh_imp_[A-Za-z0-9_-]*' | head -n 1)"
[ -n "$import_key" ] || die "kein Import-Schlüssel erzeugt"

step "Caddy: HTTPS, HSTS, Health"
dc exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$TEST_TMP/caddy-root.crt"
headers="$(curl -sS --cacert "$TEST_TMP/caddy-root.crt" -D - -o "$TEST_TMP/health.json" https://localhost/api/health)"
grep -q '"status":"ok"' "$TEST_TMP/health.json" || die "Health-Check nicht ok: $(cat "$TEST_TMP/health.json")"
grep -qi '^strict-transport-security: max-age=63072000' <<<"$headers" || die "HSTS fehlt"

step "Anmeldeschicht (auth_service per SET ROLE): Einladung einlösen beginnen"
token="${link#*#}"
start="$(curl -sS --cacert "$TEST_TMP/caddy-root.crt" -H 'Content-Type: application/json' -H 'Origin: https://localhost' \
  --data "{\"token\":\"$token\"}" https://localhost/api/auth/invite/start)"
[ "$(jq -r .displayName <<<"$start" 2>/dev/null)" = "Erste Admin" ] || die "Einladung nicht einlösbar: $start"

step "Import-API (import_service per SET ROLE): Schlüssel gültig, leerer Batch abgelehnt"
import_post() {
  curl -sS --cacert "$TEST_TMP/caddy-root.crt" -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $1" \
    -H 'Content-Type: application/json' --data '{}' https://localhost/api/import/winworker/v1
}
[ "$(import_post "$import_key")" = "400" ] || die "Import-API erkennt gültigen Schlüssel nicht"
[ "$(import_post "${import_key%?}x")" = "401" ] || die "Import-API nimmt falschen Schlüssel an"
grep -qi '^content-security-policy:' <<<"$headers" || die "CSP fehlt"
grep -qi '^server:' <<<"$headers" && die "Server-Header sichtbar"
[ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost/)" = "308" ] || die "HTTP leitet nicht auf HTTPS um"

step "pgBackRest: Stanza, Full-Backup"
dc exec -T postgres mh-backup init
dc exec -T postgres mh-backup full

step "pg_dump an den zweiten Ort"
owner_sql "insert into tenants (slug, name) values ('test-b', 'Testbetrieb B')"
dc --profile tools run --rm backup

step "Änderung nach allen Backups (nur über WAL wiederherstellbar)"
owner_sql "insert into tenants (slug, name) values ('test-c', 'Testbetrieb C')"
dc exec -T postgres mh-backup check # erzwingt WAL-Wechsel und wartet auf die Archivierung

step "Restore-Test"
dc --profile tools run --rm restore-test || { cat "$TEST_TMP/reports/latest.md" 2>/dev/null; die "Restore-Test fehlgeschlagen"; }
report="$TEST_TMP/reports/latest.json"
cat "$TEST_TMP/reports/latest.md"
[ "$(jq -r .result "$report")" = "ERFOLGREICH" ] || die "Bericht meldet Fehler"
[ "$(jq -r .rows.pitr.tenants "$report")" = "3" ] || die "PITR-Restore hat nicht alle Mandanten (erwartet 3)"
[ "$(jq -r .rows.dump.tenants "$report")" = "2" ] || die "pg_dump-Restore hat nicht den Stand des Dumps (erwartet 2)"
[ "$(jq -r .facts.dump_restore "$report")" = "ok" ] || die "pg_dump-Restore nicht ok"

step "Restore-Test erkennt fehlende Backups"
rm -rf "$TEST_TMP/s3/dumps/dumps" 2>/dev/null || docker run --rm -v "$TEST_TMP:/t" alpine:3 rm -rf /t/s3/dumps/dumps
if dc --profile tools run --rm restore-test >/dev/null 2>&1; then die "Restore-Test meldet Erfolg ohne pg_dump"; fi
[ "$(jq -r .result "$report")" = "FEHLGESCHLAGEN" ] || die "Bericht ohne pg_dump nicht als Fehler markiert"

step "Notfall-PITR auf einen Restore-Punkt (docs/backup.md, Variante A)"
dc exec -T postgres psql -X -qAt -U postgres -c "select pg_create_restore_point('smoke-vorher')" >/dev/null
owner_sql "insert into tenants (slug, name) values ('test-d', 'Testbetrieb D')"
dc exec -T postgres mh-backup check
dc stop web caddy postgres
dc run --rm --no-deps postgres mh-restore name smoke-vorher
dc up -d --wait postgres
[ "$(owner_sql 'select count(*) from tenants')" = "3" ] || die "PITR auf Restore-Punkt: falscher Stand"
dc exec -T postgres mh-backup check # Archivierung läuft auf dem neuen Timeline-Zweig weiter
dc up -d --wait

printf '\nSMOKE-TEST ERFOLGREICH\n'
