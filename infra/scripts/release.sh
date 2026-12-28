#!/usr/bin/env bash
# Liefert den aktuellen Stand von main auf diese Instanz aus (als malerhub in ihrem Klon, z. B. /opt/malerhub):
#   infra/scripts/release.sh
# Üblicher Weg ist "sudo malerhub-release", das startet dieses Skript als Dienst. Prüft, was deploy.sh bewusst nicht
# kennt: Der Stand ist genau origin/main, und die CI war für genau diesen Commit grün. Es gibt absichtlich keine
# Auswahl eines Stands. Notfall und Staging: deploy.sh <commit>. Entscheidung: ADR 0038.
# Privates Repo: Token (nur "Actions: read") in /etc/malerhub/github-token, siehe docs/operations.md.
set -euo pipefail
cd "$(dirname "$0")"
die() { echo "ABBRUCH: $*" >&2; exit 1; }
[ $# = 0 ] || die "release.sh nimmt keinen Stand an, es liefert immer main aus. Bestimmter Stand: deploy.sh <commit>."

# Diese Workflows müssen beim Push auf main für genau diesen Commit grün gewesen sein.
workflows=(.github/workflows/ci.yml .github/workflows/infra.yml)
token_file="${GITHUB_TOKEN_FILE:-/etc/malerhub/github-token}"

git fetch --quiet --prune origin "+refs/heads/main:refs/remotes/origin/main" || die "main lässt sich nicht von GitHub holen."
commit="$(git rev-parse --verify "refs/remotes/origin/main^{commit}")"
echo "==> main steht auf ${commit:0:12}: $(git log -1 --format=%s "$commit")"

# git@github.com:<besitzer>/<repo>.git, ssh://git@github.com/… oder https://github.com/…
url="$(git config --get remote.origin.url)"
[[ "$url" =~ ^(git@github\.com:|ssh://git@github\.com/|https://github\.com/)([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)$ ]] ||
  die "origin ist kein GitHub-Repo, die CI lässt sich nicht prüfen."
repo="${BASH_REMATCH[2]%.git}"

# Über stdin statt als Argument: Die Prozessliste ist für andere Benutzer lesbar.
auth() {
  [ -e "$token_file" ] || return 0
  local token
  token="$(cat "$token_file")" || die "$token_file ist nicht lesbar (Gruppe malerhub, Rechte 640)."
  [[ "$token" =~ ^[A-Za-z0-9_]+$ ]] || die "$token_file enthält kein gültiges Token."
  printf 'header = "Authorization: Bearer %s"\n' "$token"
}
config="$(auth)"
runs="$(curl -fsS -m 30 --config - -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/$repo/actions/runs?head_sha=$commit&event=push&branch=main&per_page=100" <<<"$config")" ||
  die "GitHub gibt den Stand der CI nicht heraus. Token abgelaufen oder bei privatem Repo nicht hinterlegt?"

for workflow in "${workflows[@]}"; do
  # Bei mehreren Läufen zählt der neueste.
  state="$(jq -r --arg path "$workflow" --arg commit "$commit" '
    [.workflow_runs[] | select((.path | split("@")[0]) == $path and .head_sha == $commit
      and .event == "push" and .head_branch == "main")]
    | max_by(.run_number) | if . == null then "fehlt" elif .status != "completed" then "läuft" else .conclusion end' <<<"$runs")" ||
    die "unerwartete Antwort von GitHub."
  case "$state" in
    success) echo "ok      CI: $workflow" ;;
    läuft) die "CI läuft noch: $workflow. In ein paar Minuten erneut versuchen." ;;
    fehlt) die "CI ist für diesen Stand nicht gelaufen: $workflow." ;;
    *) die "CI ist nicht grün: $workflow ($state). Erst auf main beheben oder den Lauf auf GitHub wiederholen." ;;
  esac
done

exec ./deploy.sh "$commit"
