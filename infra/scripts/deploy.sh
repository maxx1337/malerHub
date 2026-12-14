#!/usr/bin/env bash
# Deployment auf dem Server (als Deploy-Benutzer im Repo-Klon, z. B. /opt/malerhub):
#   infra/scripts/deploy.sh [git-ref]        Standard: origin/main
# Ablauf: Restore-Test prüfen → Code holen → Images bauen → Restore-Punkt → Rollen →
#         Migrationen → Dienste starten → Health-Check über HTTPS.
# Erstes Deployment (noch kein Restore-Test möglich): ALLOW_WITHOUT_RESTORE_TEST=1
set -euo pipefail

cd "$(dirname "$0")/.."
ref="${1:-origin/main}"
dc() { docker compose "$@"; }
envval() { sed -n "s/^$1=//p" .env | tail -n 1; }

[ -f .env ] || { echo "infra/.env fehlt (Vorlage: infra/.env.example)." >&2; exit 1; }

# Ohne erfolgreichen Restore-Test der letzten 31 Tage kein Release (siehe Skill release-check).
report="$(envval RESTORE_REPORT_DIR)"
report="${report:-/var/lib/malerhub/restore-reports}/latest.json"
if [ "${ALLOW_WITHOUT_RESTORE_TEST:-0}" != "1" ]; then
  if [ ! -f "$report" ] || [ "$(jq -r .result "$report")" != "ERFOLGREICH" ] ||
    [ -n "$(find "$report" -mtime +31)" ]; then
    echo "Kein erfolgreicher Restore-Test in den letzten 31 Tagen ($report)." >&2
    echo "Erst 'infra/scripts/backup-job.sh restore-test' ausführen (oder ALLOW_WITHOUT_RESTORE_TEST=1 beim ersten Deployment)." >&2
    exit 1
  fi
fi

git fetch --prune origin
git -c advice.detachedHead=false checkout --detach "$ref"
MALERHUB_VERSION="$(git rev-parse --short=12 HEAD)"
export MALERHUB_VERSION
echo "==> Version $MALERHUB_VERSION"

dc --profile tools build --pull
dc up -d --wait postgres

# Benannter Restore-Punkt: Ziel für Point-in-Time-Recovery, falls die Migration Daten beschädigt.
dc exec -T postgres psql -X -qAt -U postgres -c "select pg_create_restore_point('deploy-$MALERHUB_VERSION')" >/dev/null

dc exec -T postgres mh-db-roles
# Migrationen laufen in einer Transaktion; bei einem Verbindungsabbruch ist ein zweiter Versuch sicher.
dc --profile tools run --rm --no-deps migrate || { sleep 5; dc --profile tools run --rm --no-deps migrate; }
dc up -d --wait --remove-orphans

domain="$(envval MALERHUB_DOMAIN)"
for _ in $(seq 1 30); do
  if curl -fsS -m 5 "https://$domain/api/health" >/dev/null; then
    echo "==> Deployment $MALERHUB_VERSION erfolgreich, https://$domain/api/health ist ok."
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done
echo "Health-Check über https://$domain fehlgeschlagen. Logs: docker compose logs --tail 100 web caddy" >&2
exit 1
