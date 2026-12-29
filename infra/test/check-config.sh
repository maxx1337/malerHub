#!/usr/bin/env bash
# Test für infra/scripts/check-config.sh mit den echten Vorlagen und compose.yaml. Braucht docker compose (nur
# "config", kein laufendes Docker) und jq.
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(mktemp -d)"
trap 'rm -rf "${T:?}"' EXIT
unset COMPOSE_FILE COMPOSE_PROJECT_NAME
failed=0
# Der Schlüssel steht in infra/app.env (kann fehlen): Der Test setzt ihn über eine eigene Compose-Datei.
cat >"$T/key.yaml" <<'YAML'
services:
  web:
    environment:
      DATA_ENCRYPTION_KEY: "${TEST_KEY-}"
YAML
export COMPOSE_FILE="compose.yaml:$T/key.yaml"
TEST_KEY="$(head -c 32 /dev/zero | base64)"
export TEST_KEY
fall() { # fall <ok|fehler> <Name> <Vorlage> [<sed-Ausdruck>]; leere Werte der Vorlage bekommen einen Platzhalter
  local ist=ok
  sed -e 's/=$/=x/' -e "${4:-}" "$3" >"$T/env"
  COMPOSE_ENV_FILES="$T/env" scripts/check-config.sh >"$T/out" 2>&1 || ist=fehler
  if [ "$ist" = "$1" ]; then echo "ok      $2"; else echo "FEHLER  $2: $ist statt $1"; cat "$T/out"; failed=1; fi
}
nennt() { grep -q "$1" "$T/out" || { echo "FEHLER  Meldung nennt $1 nicht"; cat "$T/out"; failed=1; }; }
fall ok "Vorlage Produktion" .env.example
fall fehler "Produktion ohne Backups" .env.example 's/^BACKUPS=.*/BACKUPS=off/'; nennt BACKUPS=on
fall fehler "BACKUPS mit unbekanntem Wert" .env.example 's/^BACKUPS=.*/BACKUPS=nein/'
for name in $(grep -oE '^(BACKUP_S3_(ENDPOINT|REGION|BUCKET|ACCESS_KEY|SECRET_KEY)|BACKUP_CIPHER_PASS|DUMP_S3_(ENDPOINT|REGION|BUCKET|ACCESS_KEY|SECRET_KEY)|DUMP_AGE_[A-Z_]+|RESTORE_REPORT_DIR)=' .env.example | tr -d =); do
  fall fehler "Produktion ohne $name" .env.example "s/^$name=.*/$name=/"; nennt "$name"
done
fall fehler "unbekannte Umgebung" .env.example 's/^MALERHUB_ENVIRONMENT=.*/MALERHUB_ENVIRONMENT=prod/'
fall ok "Vorlage Staging, ohne Backups" staging.env.example
fall fehler "Staging mit Backups, aber ohne Buckets" staging.env.example 's/^BACKUPS=.*/BACKUPS=on/'
TEST_KEY="" fall fehler "ohne DATA_ENCRYPTION_KEY" staging.env.example; nennt DATA_ENCRYPTION_KEY
TEST_KEY="a2V6" fall fehler "zu kurzer DATA_ENCRYPTION_KEY" .env.example; nennt DATA_ENCRYPTION_KEY
exit "$failed"
