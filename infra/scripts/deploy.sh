#!/usr/bin/env bash
# Deployment auf dem Server (als Deploy-Benutzer im Repo-Klon, z. B. /opt/malerhub):
#   infra/scripts/deploy.sh [git-ref]        Standard: origin/main
# Ablauf: Restore-Test prüfen → Code holen → Images bauen → Restore-Punkt → Rollen →
#         Migrationen → Dienste starten → Health-Check über HTTPS.
# Erstes Deployment (noch kein Restore-Test möglich): ALLOW_WITHOUT_RESTORE_TEST=1
# Gibt es Staging (ADR 0036), nimmt die Produktion nur Stände an, die dort erfolgreich liefen.
# Notfall: ALLOW_WITHOUT_STAGING=1
set -euo pipefail

cd "$(dirname "$0")/.."
ref="${1:-origin/main}"
[ -f .env ] || { echo "infra/.env fehlt (Vorlage: infra/.env.example)." >&2; exit 1; }

# Nur ein Deployment gleichzeitig: Zwei Builds (Produktion und Staging) sprengen den Arbeitsspeicher.
exec 9>/tmp/malerhub-deploy.lock
flock -n 9 || { echo "Es läuft schon ein Deployment, warte …" >&2; flock 9; }

# Werte so, wie Compose sie auflöst (keine eigene .env-Auswertung).
cfg="$(docker compose --profile tools config --format json)"
url="$(jq -er '.services.web.environment.APP_URL' <<<"$cfg")"
# Stände, die auf Staging erfolgreich liefen (ein Commit je Zeile).
staging_log="${STAGING_LOG:-/var/lib/malerhub/staging-commits}"
# compose.staging.yaml schaltet Backups ab, in der Produktion gibt es den Dienst immer.
is_staging=0
jq -e '.services["restore-test"]' <<<"$cfg" >/dev/null || is_staging=1

# Ohne erfolgreichen Restore-Test der letzten 31 Tage kein Release (siehe Skill release-check).
if [ "$is_staging" = "0" ] && [ "${ALLOW_WITHOUT_RESTORE_TEST:-0}" != "1" ]; then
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
# Ob es Staging gibt, sagt die Konfiguration, nicht der Nachweis: Fehlt er oder ist er unlesbar, bricht es ab.
# http://staging.invalid ist der Platzhalter aus compose.yaml für "kein Staging".
staging_domain="$(jq -r '.services.caddy.environment.MALERHUB_STAGING_DOMAIN // ""' <<<"$cfg")"
if [ "$is_staging" = "0" ] && [ -n "$staging_domain" ] && [ "$staging_domain" != "http://staging.invalid" ] &&
  [ "${ALLOW_WITHOUT_STAGING:-0}" != "1" ] && ! grep -qxF "$commit" "$staging_log"; then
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
# Das Caddyfile ist als einzelne Datei eingebunden: Nach einem Checkout sieht der laufende Container noch die
# alte, bis er neu startet. Verglichen wird mit ihm statt mit git, damit auch ein zweiter Versuch nach einem
# Abbruch die Änderung lädt.
if [ "$is_staging" = "0" ] &&
  ! docker compose exec -T caddy cat /etc/caddy/Caddyfile | cmp -s - caddy/Caddyfile; then
  echo "==> Caddyfile geändert, Caddy startet neu"
  docker compose restart caddy
fi

# Gesund heißt: 200 ohne Weiterleitung, Status ok und genau dieser Commit. Auf Staging zusätzlich "noindex", das
# Caddy nur dort setzt: Sonst könnte eine falsche Adresse mit der Antwort der Produktion Stände freigeben.
answer="$(mktemp -d)"
trap 'rm -rf "$answer"' EXIT
healthy() {
  [ "$(curl -sS -m 5 -D "$answer/head" -o "$answer/body" -w '%{http_code}' "$url/api/health")" = "200" ] || return 1
  jq -e --arg commit "$commit" '.status == "ok" and .version == $commit' "$answer/body" >/dev/null 2>&1 || return 1
  [ "$is_staging" = "0" ] || grep -qi '^x-robots-tag:.*noindex' "$answer/head"
}
for _ in $(seq 1 30); do
  if healthy; then
    echo "==> Deployment $version erfolgreich, $url/api/health ist ok."
    [ "$is_staging" = "0" ] || echo "$commit" >>"$staging_log"
    # Vorherige :latest-Images (bzw. :staging) sind jetzt unbenannt und werden entfernt (Platte läuft nicht voll).
    docker image prune -f >/dev/null
    docker builder prune -f --filter until=168h >/dev/null
    exit 0
  fi
  sleep 2
done
echo "Health-Check über $url fehlgeschlagen (erwartet: 200, Status ok, Version $version). Zeigt die Adresse hierher? Logs: docker compose logs --tail 100 web caddy" >&2
exit 1
