#!/usr/bin/env bash
# Sichert die Daten von Uptime Kuma und ntfy (SQLite) als tar.gz auf dem Monitoring-Server.
#   infra/monitoring/backup.sh [zielordner]    (Standard: /var/backups/malerhub-monitoring)
# Stoppt beide Dienste kurz (konsistente SQLite-Dateien), danach Start. Behält 14 Tage.
# Die Archive enthalten Push-Tokens, ntfy-Konten und Kuma-Anmeldedaten: nur root lesbar.
set -euo pipefail
cd "$(dirname "$0")"

dest="${1:-/var/backups/malerhub-monitoring}"
keep_days="${MONITORING_BACKUP_DAYS:-14}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
umask 077
mkdir -p "$dest"

docker compose stop uptime-kuma ntfy
# Dienste auch bei Fehlern wieder starten, sonst fehlt die Überwachung.
trap 'docker compose start uptime-kuma ntfy' EXIT

docker compose run --rm -T --no-deps --entrypoint tar uptime-kuma -czf - -C /app/data . \
  >"$dest/kuma-$stamp.tar.gz"
docker compose run --rm -T --no-deps --entrypoint tar ntfy -czf - -C /var/lib/ntfy . \
  >"$dest/ntfy-$stamp.tar.gz"

find "$dest" -maxdepth 1 -type f -name '*.tar.gz' -mtime +"$keep_days" -delete
echo "Monitoring-Backup: $dest/{kuma,ntfy}-$stamp.tar.gz"
