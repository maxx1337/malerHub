#!/usr/bin/env bash
# Deployment auf dem Server (als Deploy-Benutzer im Repo-Klon, z. B. /opt/malerhub):
#   infra/scripts/deploy.sh [git-ref]        Standard: origin/main
# Ablauf: Restore-Test prüfen → Code holen → Images bauen → Restore-Punkt → Rollen →
#         Migrationen → Dienste starten → Health-Check über HTTPS.
# Erstes Deployment (noch kein Restore-Test möglich): ALLOW_WITHOUT_RESTORE_TEST=1
set -euo pipefail

cd "$(dirname "$0")/.."
ref="${1:-origin/main}"
[ -f .env ] || { echo "infra/.env fehlt (Vorlage: infra/.env.example)." >&2; exit 1; }

# Werte so, wie Compose sie auflöst (keine eigene .env-Auswertung).
cfg="$(docker compose --profile tools config --format json)"
domain="$(jq -er '.services.caddy.environment.MALERHUB_DOMAIN' <<<"$cfg")"
report="$(jq -er '.services["restore-test"].volumes[] | select(.target == "/reports") | .source' <<<"$cfg")/latest.json"

# Ohne erfolgreichen Restore-Test der letzten 31 Tage kein Release (siehe Skill release-check).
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
version="$(git rev-parse --short=12 HEAD)"
echo "==> Version $version"

docker compose --profile tools build --pull
docker compose up -d --wait postgres

# Benannter Restore-Punkt: Ziel für Point-in-Time-Recovery, falls die Migration Daten beschädigt.
docker compose exec -T postgres mh-backup restore-point "deploy-$version"
docker compose exec -T postgres mh-db-roles
# Migrationen laufen in einer Transaktion; bei einem Verbindungsabbruch ist ein zweiter Versuch sicher.
docker compose --profile tools run --rm --no-deps migrate ||
  { echo "Migration: zweiter Versuch" >&2; sleep 5; docker compose --profile tools run --rm --no-deps migrate; }
docker compose up -d --wait --remove-orphans

for _ in $(seq 1 30); do
  if curl -fsS -m 5 "https://$domain/api/health" >/dev/null; then
    echo "==> Deployment $version erfolgreich, https://$domain/api/health ist ok."
    # Vorherige :latest-Images sind jetzt unbenannt und werden entfernt (Platte läuft nicht voll).
    docker image prune -f >/dev/null
    docker builder prune -f --filter until=168h >/dev/null
    exit 0
  fi
  sleep 2
done
echo "Health-Check über https://$domain fehlgeschlagen. Logs: docker compose logs --tail 100 web caddy" >&2
exit 1
