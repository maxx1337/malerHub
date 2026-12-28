#!/usr/bin/env bash
# Test für infra/scripts/release.sh: nur origin/main und nur mit grüner CI. Echtes Skript und echtes git, curl und
# deploy.sh als Attrappen.
set -euo pipefail
cd "$(dirname "$0")/.."
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
failed=0
export T GIT_CONFIG_GLOBAL="$T/gitconfig" GITHUB_TOKEN_FILE="$T/token"

mkdir -p "$T/bin" "$T/quelle/infra/scripts"
cp scripts/release.sh "$T/quelle/infra/scripts/"
# shellcheck disable=SC2016 # $T und $1 erst im Skript auflösen
printf '#!/bin/sh\necho "$1" >"$T/ausgeliefert"\n' >"$T/quelle/infra/scripts/deploy.sh"
chmod +x "$T/quelle/infra/scripts/deploy.sh"
git config --file "$T/gitconfig" user.name test
git config --file "$T/gitconfig" user.email test@example.test
git config --file "$T/gitconfig" "url.$T/quelle.insteadOf" git@github.com:muster/app.git
q() { git -C "$T/quelle" "$@"; }
q init -q -b main && q add -A && q commit -qm alt
git clone -q git@github.com:muster/app.git "$T/klon"
q commit -q --allow-empty -m neu
commit="$(q rev-parse main)"
# Ein neuerer Stand auf einem anderen Branch darf nie ausgeliefert werden.
q checkout -q -b anderer && q commit -q --allow-empty -m "nicht gemergt" && q checkout -q main

cat >"$T/bin/curl" <<'SH'
#!/bin/sh
echo "$*" >"$T/argumente"
cat >"$T/eingabe"
[ ! -e "$T/github-fehler" ] || exit 22
cat "$T/antwort"
SH
chmod +x "$T/bin/curl"

lauf() { # lauf <workflow> <status> <ergebnis> [nummer] [ereignis] [commit]
  jq -nc --arg path ".github/workflows/$1.yml" --arg status "$2" --arg conclusion "$3" --argjson nr "${4:-1}" \
    --arg event "${5:-push}" --arg sha "${6:-$commit}" \
    '{path: $path, status: $status, conclusion: $conclusion, run_number: $nr, event: $event, head_sha: $sha, head_branch: "main"}'
}
antwort() { jq -s '{workflow_runs: .}' >"$T/antwort"; }
erwartet() { # erwartet <ok|fehler> <Name> [argumente…]
  local soll="$1" name="$2" ist=ok
  shift 2
  rm -f "$T/ausgeliefert"
  PATH="$T/bin:$PATH" "$T/klon/infra/scripts/release.sh" "$@" >"$T/out" 2>&1 || ist=fehler
  # Ausgeliefert wird genau dann, wenn alles stimmt, und genau der Stand von main.
  [ "$(cat "$T/ausgeliefert" 2>/dev/null || true)" = "$([ "$soll" = fehler ] || echo "$commit")" ] || ist="falsch ausgeliefert"
  if [ "$ist" = "$soll" ]; then echo "ok      $name"; else echo "FEHLER  $name: $ist statt $soll"; cat "$T/out"; failed=1; fi
}
gruen="$(lauf ci completed success)"

{ echo "$gruen"; lauf infra completed success; } | antwort; erwartet ok "CI grün, neuester Stand von main"
erwartet fehler "Angabe eines Stands" "$(q rev-parse anderer)"
{ echo "$gruen"; lauf infra in_progress ""; } | antwort; erwartet fehler "CI läuft noch"
{ echo "$gruen"; lauf infra completed failure; } | antwort; erwartet fehler "CI rot"
{ echo "$gruen"; lauf infra completed cancelled; } | antwort; erwartet fehler "CI abgebrochen"
echo "$gruen" | antwort; erwartet fehler "ein Workflow fehlt"
{ echo "$gruen"; lauf infra completed success 1 pull_request; } | antwort; erwartet fehler "nur im Pull Request grün"
{ echo "$gruen"; lauf infra completed success 1 push "$(q rev-parse main~1)"; } | antwort; erwartet fehler "nur für einen anderen Commit grün"
{ echo "$gruen"; lauf infra completed success 1; lauf infra completed failure 2; } | antwort; erwartet fehler "neuester Lauf rot"
{ echo "$gruen"; lauf infra completed success 2; lauf infra completed failure 1; } | antwort; erwartet ok "neuester Lauf grün"
echo '{}' >"$T/antwort"; erwartet fehler "unerwartete Antwort"
{ echo "$gruen"; lauf infra completed success; } | antwort
touch "$T/github-fehler"; erwartet fehler "GitHub nicht erreichbar oder Token ungültig"; rm "$T/github-fehler"

echo "github_pat_geheim" >"$T/token"; erwartet ok "mit Token"
grep -q "Bearer github_pat_geheim" "$T/eingabe" || { echo "FEHLER  Token wird nicht gesendet"; failed=1; }
if grep -q geheim "$T/argumente" "$T/out"; then echo "FEHLER  Token steht in Prozessliste oder Ausgabe"; failed=1; fi
printf 'x"\nurl = "https://fremd.test"\n' >"$T/token"; erwartet fehler "ungültiges Token"
rm "$T/token"
git -C "$T/klon" config remote.origin.url https://fremd.test/muster/app.git
git config --file "$T/gitconfig" --replace-all "url.$T/quelle.insteadOf" https://fremd.test/muster/app.git
erwartet fehler "anderer Git-Server"
exit "$failed"
