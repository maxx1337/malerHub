#!/usr/bin/env bash
# Deployment einer Instanz (als malerhub in ihrem Repo-Klon, z. B. /opt/malerhub), für alle Instanzen gleich:
#   infra/scripts/deploy.sh [git-ref]        Standard: origin/main
# Ablauf: Konfiguration und Restore-Test prüfen → Code holen → Images bauen → Restore-Punkt → Rollen →
#         Migrationen → Dienste starten → Health-Check über HTTPS.
# Erstes Deployment (noch kein Restore-Test möglich): ALLOW_WITHOUT_RESTORE_TEST=1
# Mit RELEASE_GATE_FILE nur Stände, die eine andere Instanz dort eingetragen hat (RELEASE_LOG_FILE, ADR 0036).
# Notfall: ALLOW_WITHOUT_STAGING=1
set -euo pipefail

cd "$(dirname "$0")/.."
ref="${1:-origin/main}"
[ -f .env ] || { echo "infra/.env fehlt (Vorlage: infra/.env.example)." >&2; exit 1; }

# Nur ein Deployment gleichzeitig: Zwei Builds (zwei Instanzen) sprengen den Arbeitsspeicher.
exec 9>/tmp/malerhub-deploy.lock
flock -n 9 || { echo "Es läuft schon ein Deployment, warte …" >&2; flock 9; }

# Werte so, wie Compose sie auflöst (keine eigene .env-Auswertung).
cfg="$(docker compose --profile tools config --format json)"
url="$(jq -er '.services.web.environment.APP_URL' <<<"$cfg")"
setting() { jq -r --arg key "$1" '."x-malerhub"[$key] // ""' <<<"$cfg"; }
instance="$(jq -er .name <<<"$cfg")"
scripts/check-config.sh - <<<"$cfg"
docker network inspect "$instance-proxy" >/dev/null 2>&1 ||
  { echo "Netz $instance-proxy fehlt. Erst beim Proxy eintragen: infra/proxy/proxy.sh add $instance <domain>" >&2; exit 1; }

# Ohne erfolgreichen Restore-Test der letzten 31 Tage kein Release (siehe Skill release-check).
if [ "$(setting backups)" = "on" ] && [ "${ALLOW_WITHOUT_RESTORE_TEST:-0}" != "1" ]; then
  report="$(jq -er '.services["restore-test"].volumes[] | select(.target == "/reports") | .source' <<<"$cfg")/latest.json"
  if [ ! -f "$report" ] || [ "$(jq -r .result "$report")" != "ERFOLGREICH" ] ||
    [ -n "$(find "$report" -mtime +31)" ]; then
    echo "Kein erfolgreicher Restore-Test in den letzten 31 Tagen ($report)." >&2
    echo "Erst 'infra/scripts/backup-job.sh restore-test' ausführen (oder ALLOW_WITHOUT_RESTORE_TEST=1 beim ersten Deployment)." >&2
    exit 1
  fi
fi

git fetch --prune origin
commit="$(git rev-parse --verify "$ref^{commit}")"
# Fehlt die Liste oder ist sie unlesbar, bricht es ab.
gate="$(setting release_gate_file)"
if [ -n "$gate" ] && [ "${ALLOW_WITHOUT_STAGING:-0}" != "1" ] && ! grep -qxF "$commit" "$gate"; then
  echo "Stand ${commit:0:12} lief noch nicht auf Staging. Erst dort: infra/scripts/deploy.sh ${commit:0:12}" >&2
  echo "(Notfall: ALLOW_WITHOUT_STAGING=1)" >&2
  exit 1
fi
git -c advice.detachedHead=false checkout --detach "$commit"
version="${commit:0:12}"
echo "==> Version $version"

# Landet im Image, /api/health nennt ihn als "version".
export MALERHUB_COMMIT="$commit"
docker compose --profile tools build --pull
docker compose up -d --wait postgres

# Benannter Restore-Punkt: Ziel für Point-in-Time-Recovery, falls die Migration Daten beschädigt.
docker compose exec -T postgres mh-backup restore-point "deploy-$version"
docker compose exec -T postgres mh-db-roles
# Migrationen laufen in einer Transaktion; bei einem Verbindungsabbruch ist ein zweiter Versuch sicher.
docker compose --profile tools run --rm --no-deps migrate ||
  { echo "Migration: zweiter Versuch" >&2; sleep 5; docker compose --profile tools run --rm --no-deps migrate; }
docker compose up -d --wait --remove-orphans

# Gesund heißt: 200 ohne Weiterleitung, Status ok, genau dieser Commit und diese Instanz. Zeigt die Adresse
# versehentlich auf eine andere Instanz, ist das Deployment gescheitert und gibt nichts frei.
answer="$(mktemp -d)"
trap 'rm -rf "$answer"' EXIT
healthy() {
  [ "$(curl -sS -m 5 -o "$answer/body" -w '%{http_code}' "$url/api/health")" = "200" ] || return 1
  jq -e --arg commit "$commit" --arg instance "$instance" \
    '.status == "ok" and .version == $commit and .instance == $instance' "$answer/body" >/dev/null 2>&1
}
for _ in $(seq 1 30); do
  if healthy; then
    echo "==> Deployment $version erfolgreich, $url/api/health ist ok."
    log="$(setting release_log_file)"
    [ -z "$log" ] || echo "$commit" >>"$log"
    # Die vorherigen Images dieser Instanz sind jetzt unbenannt und werden entfernt (Platte läuft nicht voll).
    docker image prune -f >/dev/null
    docker builder prune -f --filter until=168h >/dev/null
    exit 0
  fi
  sleep 2
done
echo "Health-Check über $url fehlgeschlagen (erwartet: 200, Status ok, Version $version, Instanz $instance)." >&2
echo "Ist die Adresse beim Proxy eingetragen (infra/proxy/proxy.sh list)? Logs: docker compose logs --tail 100 web" >&2
exit 1
