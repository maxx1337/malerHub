#!/usr/bin/env bash
# Backup-Jobs für systemd-Timer (infra/systemd) oder von Hand:
#   infra/scripts/backup-job.sh full|diff|info|dump|restore-test
# Respektiert COMPOSE_PROJECT_NAME/COMPOSE_FILE/COMPOSE_ENV_FILES (so ruft ihn auch der Smoke-Test).
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  full | diff | info) docker compose exec -T postgres mh-backup "$1" ;;
  dump) docker compose --profile tools run --rm backup ;;
  restore-test) docker compose --profile tools run --rm restore-test ;;
  *)
    echo "Aufruf: backup-job.sh full|diff|info|dump|restore-test" >&2
    exit 2
    ;;
esac
