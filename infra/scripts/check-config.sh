#!/usr/bin/env bash
# Prüft die aufgelöste Konfiguration einer Instanz (deploy.sh ruft es auf, die CI prüft damit die Vorlagen):
#   infra/scripts/check-config.sh                 liest infra/.env über docker compose
#   … config --format json | check-config.sh -    liest eine fertige Konfiguration
# Nennt nur Namen von Variablen, nie Werte.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${1:-}" = "-" ]; then cfg="$(cat)"; else cfg="$(docker compose --profile tools config --format json)"; fi
failed=0
bad() { echo "Konfiguration: $1" >&2; failed=1; }
get() { jq -r "$1 // \"\"" <<<"$cfg"; }

environment="$(get '."x-malerhub".environment')"
backups="$(get '."x-malerhub".backups')"
case "$environment" in production | staging) ;; *) bad "MALERHUB_ENVIRONMENT muss production oder staging sein." ;; esac
case "$backups" in on | off) ;; *) bad "BACKUPS muss on oder off sein." ;; esac
# Auch das, was Postgres wirklich bekommt: Eine zusätzliche Compose-Datei könnte es überschreiben.
archive="$(get '(.services.postgres.command[]? | select(startswith("archive_mode=")))')"
if [ "$environment" = "production" ] && { [ "$backups" != "on" ] || [ "$archive" != "archive_mode=on" ]; }; then
  bad "In der Produktion sind Backups Pflicht (BACKUPS=on)."
fi
# Führerscheinfotos werden nur verschlüsselt gespeichert: ohne gültigen Schlüssel kein Deployment.
key="$(get '.services.web.environment.DATA_ENCRYPTION_KEY')"
if [ "$(printf '%s' "$key" | base64 -d 2>/dev/null | wc -c)" -ne 32 ]; then
  bad "DATA_ENCRYPTION_KEY fehlt oder ist keine 32 Byte in Base64 (infra/app.env)."
fi
if [ "$backups" = "on" ]; then
  # Variable = Stelle in der aufgelösten Konfiguration
  while IFS='=' read -r name path; do
    [ -n "$(get "$path")" ] || bad "$name fehlt (Pflicht bei BACKUPS=on)."
  done <<'LIST'
BACKUP_S3_ENDPOINT=.services.postgres.environment.PGBACKREST_REPO1_S3_ENDPOINT
BACKUP_S3_REGION=.services.postgres.environment.PGBACKREST_REPO1_S3_REGION
BACKUP_S3_BUCKET=.services.postgres.environment.PGBACKREST_REPO1_S3_BUCKET
BACKUP_S3_ACCESS_KEY=.services.postgres.environment.PGBACKREST_REPO1_S3_KEY
BACKUP_S3_SECRET_KEY=.services.postgres.environment.PGBACKREST_REPO1_S3_KEY_SECRET
BACKUP_CIPHER_PASS=.services.postgres.environment.PGBACKREST_REPO1_CIPHER_PASS
DUMP_S3_ENDPOINT=(.services.backup.environment.RCLONE_CONFIG_DUMPS_ENDPOINT | ltrimstr("https://"))
DUMP_S3_REGION=.services.backup.environment.RCLONE_CONFIG_DUMPS_REGION
DUMP_S3_BUCKET=(.services.backup.environment.DUMP_REMOTE | ltrimstr("dumps:"))
DUMP_S3_ACCESS_KEY=.services.backup.environment.RCLONE_CONFIG_DUMPS_ACCESS_KEY_ID
DUMP_S3_SECRET_KEY=.services.backup.environment.RCLONE_CONFIG_DUMPS_SECRET_ACCESS_KEY
DUMP_AGE_RECIPIENT=.services.backup.environment.DUMP_AGE_RECIPIENT
DUMP_AGE_IDENTITY_FILE=(.services["restore-test"].volumes[]? | select(.target == "/run/secrets/dump_age_identity") | .source | select(. != "/dev/null"))
RESTORE_REPORT_DIR=(.services["restore-test"].volumes[]? | select(.target == "/reports") | .source | select(. != "/var/empty"))
LIST
fi
exit "$failed"
