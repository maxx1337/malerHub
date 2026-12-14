#!/usr/bin/env bash
# Backup-Jobs für systemd-Timer (infra/systemd) oder von Hand:
#   infra/scripts/backup-job.sh full|diff|dump|restore-test|info
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  full | diff) docker compose exec -T postgres mh-backup "$1" ;;
  info) docker compose exec -T postgres mh-backup info ;;
  dump) docker compose --profile tools run --rm backup ;;
  restore-test) docker compose --profile tools run --rm restore-test ;;
  *)
    echo "Aufruf: backup-job.sh full|diff|dump|restore-test|info" >&2
    exit 2
    ;;
esac
