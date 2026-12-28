#!/usr/bin/env bash
# Test für die Staging-Freigabe in infra/scripts/deploy.sh: echtes Skript und echtes git, Docker und curl als
# Attrappen. Braucht jq und flock, kein Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
failed=0
export T TMPDIR="$T" GIT_CONFIG_GLOBAL=/dev/null STAGING_LOG="$T/staging-commits"

mkdir -p "$T/bin" "$T/repo/infra/scripts" "$T/repo/infra/caddy"
cp scripts/deploy.sh "$T/repo/infra/scripts/"
echo ":80" >"$T/repo/infra/caddy/Caddyfile"
echo "infra/.env" >"$T/repo/.gitignore"
g() { git -C "$T/repo" -c user.name=test -c user.email=test@example.test "$@"; }
g init -q -b main
g add -A
g commit -qm test
g remote add origin "$T/repo"
touch "$T/repo/infra/.env"
commit="$(g rev-parse HEAD)"
export commit

cat >"$T/bin/docker" <<'SH'
#!/bin/sh
case "$*" in
  *"config --format json"*) cat "$T/config.json" ;;
  *"exec -T caddy cat"*) cat caddy/Caddyfile ;;
  *" build "*) echo "${MALERHUB_COMMIT:-}" >"$T/gebaut" ;;
esac
SH
# Antwort des Health-Checks: $T/antwort = "<Status> <Kopfzeile oder -> <JSON>". Wie curl -f: Fehler erst ab 400.
cat >"$T/bin/curl" <<'SH'
#!/bin/bash
read -r status header body <"$T/antwort"
while [ $# -gt 0 ]; do
  case "$1" in -o) out="$2"; shift ;; -D) head="$2"; shift ;; -w) format="$2"; shift ;; esac
  shift
done
[ "$status" -lt 400 ] || exit 22
[ -z "${head:-}" ] || { printf 'HTTP/2 %s\r\n' "$status"; [ "$header" = "-" ] || printf '%s\r\n' "${header/=/: }"; } >"$head"
if [ -n "${out:-}" ]; then echo "$body" >"$out"; else echo "$body"; fi
[ -z "${format:-}" ] || printf '%s' "$status"
SH
printf '#!/bin/sh\n' >"$T/bin/sleep"
chmod +x "$T/bin/"*

config() { # config <staging|produktion> [MALERHUB_STAGING_DOMAIN]
  if [ "$1" = "staging" ]; then
    echo '{"services":{"web":{"environment":{"APP_URL":"https://staging.test"}}}}'
  else
    jq -n --arg d "${2-}" '{services: {web: {environment: {APP_URL: "https://app.test"}}, "restore-test": {},
      caddy: {environment: {MALERHUB_STAGING_DOMAIN: $d}}}}'
  fi >"$T/config.json"
}
deploy() { ALLOW_WITHOUT_RESTORE_TEST=1 PATH="$T/bin:$PATH" "$T/repo/infra/scripts/deploy.sh" "$commit" >"$T/out" 2>&1; }
erwartet() { # erwartet <ok|fehler> <Name>
  local ist=ok
  deploy || ist=fehler
  if [ "$ist" = "$1" ]; then echo "ok      $2"; else echo "FEHLER  $2: $ist statt $1"; cat "$T/out"; failed=1; fi
}
eintrag() { # eintrag <ja|nein>
  local ist=nein
  if grep -qxF "$commit" "$STAGING_LOG" 2>/dev/null; then ist=ja; fi
  [ "$ist" = "$1" ] || { echo "FEHLER  Freigabe eingetragen: $ist statt $1"; failed=1; }
}
gesund="{\"status\":\"ok\",\"db\":\"ok\",\"version\":\"$commit\"}"

echo "--- Produktion: Freigabe durch Staging"
echo "200 - $gesund" >"$T/antwort"
config produktion staging.test
rm -f "$STAGING_LOG"; erwartet fehler "Nachweis fehlt"
: >"$STAGING_LOG"; erwartet fehler "Nachweis leer"
rm -f "$STAGING_LOG"; mkdir "$STAGING_LOG"; erwartet fehler "Nachweis unlesbar"; rmdir "$STAGING_LOG"
echo "${commit}0" >"$STAGING_LOG"; erwartet fehler "nur anderer Commit im Nachweis"
echo "$commit" >"$STAGING_LOG"; erwartet ok "Commit im Nachweis"
[ "$(cat "$T/gebaut")" = "$commit" ] || { echo "FEHLER  Commit nicht an den Build gegeben"; failed=1; }
rm -f "$STAGING_LOG"
ALLOW_WITHOUT_STAGING=1 erwartet ok "Notfall ohne Nachweis"
config produktion http://staging.invalid; erwartet ok "kein Staging (Platzhalter)"
config produktion ""; erwartet ok "kein Staging (leer)"
echo '200 - {"status":"ok","db":"ok","version":"alt"}' >"$T/antwort"; erwartet fehler "Produktion antwortet mit altem Stand"

echo "--- Staging: Freigabe nur bei nachgewiesenem Stand"
config staging
fall() { rm -f "$STAGING_LOG"; echo "$3" >"$T/antwort"; erwartet "$1" "$2"; eintrag "$([ "$1" = ok ] && echo ja || echo nein)"; }
fall ok "richtiger Stand über die Staging-Adresse" "200 X-Robots-Tag=noindex $gesund"
fall fehler "Weiterleitung" "308 X-Robots-Tag=noindex $gesund"
fall fehler "andere Version" '200 X-Robots-Tag=noindex {"status":"ok","db":"ok","version":"alt"}'
fall fehler "ohne Version" '200 X-Robots-Tag=noindex {"status":"ok","db":"ok"}'
fall fehler "Produktion mit demselben Commit" "200 - $gesund"
fall fehler "Datenbank fehlt" '503 X-Robots-Tag=noindex {"status":"error"}'
fall fehler "Status nicht ok" "200 X-Robots-Tag=noindex {\"status\":\"error\",\"version\":\"$commit\"}"
fall fehler "kein JSON" "200 X-Robots-Tag=noindex <html>"
exit "$failed"
