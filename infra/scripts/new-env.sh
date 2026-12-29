#!/usr/bin/env bash
# Legt infra/.env aus der Vorlage an, füllt alle selbst wählbaren Secrets mit Zufallswerten und erzeugt
# DATA_ENCRYPTION_KEY in infra/app.env (ein vorhandener bleibt):
#   infra/scripts/new-env.sh production|staging
# Überschreibt nie eine vorhandene Datei und gibt keine Werte aus. Domains und Zugangsdaten der Buckets
# danach von Hand eintragen.
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  production) template=.env.example ;;
  staging) template=staging.env.example ;;
  *)
    echo "Aufruf: new-env.sh production|staging" >&2
    exit 2
    ;;
esac
[ ! -e .env ] || { echo "infra/.env gibt es schon, nichts geändert." >&2; exit 1; }

umask 077
tmp="$(mktemp .env.XXXXXX)"
trap 'rm -f "$tmp"' EXIT
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    BETTER_AUTH_SECRET= | POSTGRES_PASSWORD= | APP_OWNER_PASSWORD= | APP_LOGIN_PASSWORD= | BACKUP_CIPHER_PASS=)
      line="$line$(openssl rand -hex 24)"
      ;;
  esac
  printf '%s\n' "$line"
done <"$template" >"$tmp"
mv "$tmp" .env
trap - EXIT
[ -e app.env ] || cp app.env.example app.env
chmod 600 app.env
if ! grep -qE '^DATA_ENCRYPTION_KEY=.' app.env; then
  # Eine leere Zeile wäre ungültig und würde die neue verdecken.
  tmp="$(mktemp .env.XXXXXX)"
  trap 'rm -f "$tmp"' EXIT
  grep -v '^DATA_ENCRYPTION_KEY=' app.env >"$tmp" || true
  printf '\nDATA_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" >>"$tmp"
  mv "$tmp" app.env
  trap - EXIT
  echo "DATA_ENCRYPTION_KEY in infra/app.env erzeugt. Offline sichern."
fi
echo "infra/.env angelegt ($1). Noch leer oder Beispielwert:"
grep -nE '^[A-Z0-9_]+=($|.*example\.|age1…)' .env || true
