#!/usr/bin/env bash
# Einmaliger Umzug vom Aufbau nach ADR 0039 (ein gemeinsamer Stack, server/.env) auf eine Instanz je Ordner (ADR 0041).
# Übernimmt Passwörter, Schlüssel, Datenbanken, Fotos und Zertifikate von Produktion und Staging. Die alten Volumes und
# server/.env bleiben unverändert liegen. Ablauf: docs/server.md, „Umzug vom alten Aufbau“.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
instances="${MALERHUB_INSTANCES:-/srv/malerhub}"
old="$PWD/.env"
fail() { echo "FEHLER: $*" >&2; exit 1; }
say() { printf '\n==> %s\n' "$*"; }
volume_exists() { docker volume inspect "$1" >/dev/null 2>&1; }

[ -f "$old" ] || fail "$old fehlt, hier gibt es keinen alten Aufbau."
domain="$(sed -n 's/^DOMAIN=//p' "$old")"
if [ -z "$domain" ] || ! volume_exists malerhub_db; then fail "Kein alter Aufbau gefunden (DOMAIN oder Volume malerhub_db fehlt)."; fi
for name in app staging; do
  [ ! -e "$instances/$name" ] || fail "$instances/$name gibt es schon. Nach einem abgebrochenen Umzug: cd $instances/$name && docker compose --profile backup down -v && rm -r $instances/$name"
done

# take <name> [vorsilbe im alten]: Zeile aus der alten .env übernehmen, falls sie dort einen Wert hat
take() {
  local line
  line="$(sed -n "s/^${2:-}$1=/$1=/p" "$old" | tail -1)"
  [ -n "${line#*=}" ] || return 0
  if grep -qE "^#?$1=" .env; then
    LINE="$line" awk -v key="$1=" 'index($0, key) == 1 || index($0, "#" key) == 1 { print ENVIRON["LINE"]; next } { print }' .env >.env.new
    cat .env.new >.env
    rm .env.new
  else
    echo "$line" >>.env
  fi
}
copy_volume() { # copy_volume <alt> <neu>, ersetzt den Inhalt
  volume_exists "$1" || return 0
  docker run --rm --network none -v "$1:/from:ro" -v "$2:/to" --entrypoint sh postgres:17-alpine \
    -c 'find /to -mindepth 1 -delete && cp -a /from/. /to/'
}
migrate() { # migrate <instanz> <zusatz der alten volumes> <vorsilbe in der alten .env> [--production]
  local key
  say "$1"
  # Ausgabe nur bei einem Fehler: Anmeldelink und Hinweise gelten für die noch leere Instanz.
  ./malerhub new "$1.$domain" "${@:4}" >"$log" 2>&1 || { cat "$log"; fail "Die Instanz $1 ließ sich nicht anlegen. Die alten Daten sind unverändert."; }
  cd "$instances/$1"
  docker compose --profile backup down
  for key in AUTH_SECRET DB_PASSWORD VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY; do take "$key" "$3"; done
  if [ "$1" = app ]; then
    for key in APP_LOGIN_PASSWORD DATA_ENCRYPTION_KEY BACKUP_REPOSITORY BACKUP_S3_KEY BACKUP_S3_SECRET BACKUP_PASSWORD \
      BACKUP_PING_URL ALERT_WEBHOOK_URL JOB_PING_URLS MAIL_TRANSPORT SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD MAIL_FROM; do
      take "$key"
    done
  fi
  copy_volume "malerhub_db$2" "$1_db"
  copy_volume "malerhub_fotos$2" "$1_fotos"
  [ "$1" != app ] || copy_volume malerhub_backup app_backup
  docker compose up -d --wait web || fail "Die Instanz $1 startet mit den alten Daten nicht: cd $instances/$1 && docker compose logs setup web. Die alten Daten sind unverändert."
  docker compose up -d
  cd - >/dev/null
}

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
say "Neuen Stand bauen, die App läuft dabei weiter"
./malerhub build "$(git rev-parse HEAD)"
say "Alten Aufbau anhalten"
docker compose -p malerhub down
if volume_exists malerhub_caddy; then
  docker volume create --label com.docker.compose.project=malerhub-proxy --label com.docker.compose.volume=caddy malerhub-proxy_caddy >/dev/null
  copy_volume malerhub_caddy malerhub-proxy_caddy
fi
migrate app "" "" --production
if volume_exists malerhub_db-staging; then migrate staging -staging STAGING_; fi

# Backups sind jetzt nach Adresse getrennt. Ohne neuen Namen fände die Wiederherstellung die alten nicht, und sie
# würden nie gelöscht.
cd "$instances/app"
docker compose exec -T backup backup.sh list >/dev/null || fail "Umgezogen, aber der Backup-Speicher ist nicht lesbar: docker compose logs backup"
docker compose exec -T backup sh -c 'if [ "$(restic snapshots --host malerhub --json | jq length)" != 0 ]; then restic rewrite --host malerhub --new-host "$BACKUP_HOST" --forget; fi'
git -C "$OLDPWD" worktree remove --force .staging 2>/dev/null || true
say "Fertig: https://app.$domain läuft in $instances/app, Staging in $instances/staging"
echo "Die Datei $instances/app/.env im Passwort-Manager sichern, sie ersetzt $old."
echo "Erst wenn alles geprüft ist, die alten Daten löschen: docker volume ls -q | grep '^malerhub_' | xargs docker volume rm && rm $old"
