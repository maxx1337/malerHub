#!/usr/bin/env bash
# Test für Freigabe, Restore-Test und Health-Check in infra/scripts/deploy.sh: echtes Skript und echtes git, Docker und curl als
# Attrappen. Braucht jq und flock, kein Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
failed=0
liste="$T/staging-commits"
export T TMPDIR="$T" GIT_CONFIG_GLOBAL=/dev/null

mkdir -p "$T/bin" "$T/repo/infra/scripts"
cp scripts/deploy.sh "$T/repo/infra/scripts/"
# Eigener Test: infra/test/check-config.sh. Hier nur, dass deploy.sh auf das Ergebnis hört.
# shellcheck disable=SC2016 # $T erst im Skript auflösen
printf '#!/bin/sh\ncat >/dev/null\n[ ! -e "$T/konfiguration-falsch" ]\n' >"$T/repo/infra/scripts/check-config.sh"
chmod +x "$T/repo/infra/scripts/check-config.sh"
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
  "network inspect"*) [ ! -e "$T/kein-netz" ] ;;
  *" build "*) echo "${MALERHUB_COMMIT:-}" >"$T/gebaut" ;;
esac
SH
# Antwort des Health-Checks: $T/antwort = "<Status> <JSON>". Wie curl -f: Fehler erst ab 400.
cat >"$T/bin/curl" <<'SH'
#!/bin/bash
read -r status body <"$T/antwort"
while [ $# -gt 0 ]; do
  case "$1" in -o) out="$2"; shift ;; -w) format="$2"; shift ;; esac
  shift
done
[ "$status" -lt 400 ] || exit 22
if [ -n "${out:-}" ]; then echo "$body" >"$out"; else echo "$body"; fi
[ -z "${format:-}" ] || printf '%s' "$status"
SH
printf '#!/bin/sh\n' >"$T/bin/sleep"
chmod +x "$T/bin/"*

config() { # config <RELEASE_GATE_FILE> <RELEASE_LOG_FILE> [backups]
  jq -n --arg gate "$1" --arg log "$2" --arg backups "${3:-off}" --arg reports "$T/berichte" '{name: "test-instanz",
    "x-malerhub": {backups: $backups, release_gate_file: $gate, release_log_file: $log},
    services: {web: {environment: {APP_URL: "https://app.test"}},
      "restore-test": {volumes: [{target: "/reports", source: $reports}]}}}' >"$T/config.json"
}
deploy() { PATH="$T/bin:$PATH" "$T/repo/infra/scripts/deploy.sh" "$commit" >"$T/out" 2>&1; }
erwartet() { # erwartet <ok|fehler> <Name>
  local ist=ok
  deploy || ist=fehler
  if [ "$ist" = "$1" ]; then echo "ok      $2"; else echo "FEHLER  $2: $ist statt $1"; cat "$T/out"; failed=1; fi
}
eintrag() { # eintrag <ja|nein>
  local ist=nein
  if grep -qxF "$commit" "$liste" 2>/dev/null; then ist=ja; fi
  [ "$ist" = "$1" ] || { echo "FEHLER  Freigabe eingetragen: $ist statt $1"; failed=1; }
}
gesund="{\"status\":\"ok\",\"db\":\"ok\",\"version\":\"$commit\",\"instance\":\"test-instanz\"}"

echo "--- Freigabe (RELEASE_GATE_FILE)"
echo "200 $gesund" >"$T/antwort"
config "$liste" ""
rm -f "$liste"; erwartet fehler "Nachweis fehlt"
: >"$liste"; erwartet fehler "Nachweis leer"
rm -f "$liste"; mkdir "$liste"; erwartet fehler "Nachweis unlesbar"; rmdir "$liste"
echo "${commit}0" >"$liste"; erwartet fehler "nur anderer Commit im Nachweis"
echo "$commit" >"$liste"; erwartet ok "Commit im Nachweis"
[ "$(cat "$T/gebaut")" = "$commit" ] || { echo "FEHLER  Commit nicht an den Build gegeben"; failed=1; }
rm -f "$liste"
ALLOW_WITHOUT_STAGING=1 erwartet ok "Notfall ohne Nachweis"
config "" ""; erwartet ok "ohne Freigabeliste"

echo "--- Voraussetzungen"
touch "$T/konfiguration-falsch"; erwartet fehler "Konfiguration ungültig"; rm "$T/konfiguration-falsch"
touch "$T/kein-netz"; erwartet fehler "nicht beim Proxy eingetragen"; rm "$T/kein-netz"
mkdir "$T/berichte"
config "" "" on; erwartet fehler "kein Restore-Test"
ALLOW_WITHOUT_RESTORE_TEST=1 erwartet ok "erstes Deployment ohne Restore-Test"
echo '{"result":"FEHLGESCHLAGEN"}' >"$T/berichte/latest.json"; erwartet fehler "Restore-Test gescheitert"
echo '{"result":"ERFOLGREICH"}' >"$T/berichte/latest.json"; erwartet ok "Restore-Test aktuell"
touch -d "40 days ago" "$T/berichte/latest.json"; erwartet fehler "Restore-Test veraltet"

echo "--- Eintrag nur bei nachgewiesenem Stand (RELEASE_LOG_FILE)"
config "" "$liste"
fall() { rm -f "$liste"; echo "$3" >"$T/antwort"; erwartet "$1" "$2"; eintrag "$([ "$1" = ok ] && echo ja || echo nein)"; }
fall ok "richtiger Stand der richtigen Instanz" "200 $gesund"
fall fehler "Weiterleitung" "308 $gesund"
fall fehler "andere Version" "200 ${gesund/$commit/alt}"
fall fehler "ohne Version" '200 {"status":"ok","db":"ok","instance":"test-instanz"}'
fall fehler "andere Instanz mit demselben Commit" "200 ${gesund/test-instanz/andere}"
fall fehler "ohne Instanz" "200 {\"status\":\"ok\",\"version\":\"$commit\"}"
fall fehler "Datenbank fehlt" '503 {"status":"error"}'
fall fehler "Status nicht ok" "200 ${gesund/\"status\":\"ok\"/\"status\":\"error\"}"
fall fehler "kein JSON" "200 <html>"
exit "$failed"
