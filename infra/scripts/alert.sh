#!/usr/bin/env bash
# Von systemd bei Fehlschlag eines Jobs aufgerufen (OnFailure=malerhub-alert@%n.service).
# Meldet nur Job-Name und Host – keine Inhalte, keine Personendaten.
set -euo pipefail
cd "$(dirname "$0")/.."
unit="${1:-unbekannt}"
msg="MalerHub: Job $unit auf $(hostname -s) fehlgeschlagen. Details: journalctl -u $unit"
logger -t malerhub-alert -p user.err "$msg"
# App-Server: infra/.env, Monitoring-Server: infra/monitoring/.env
url=""
for file in .env monitoring/.env; do
  [ -n "$url" ] || [ ! -f "$file" ] || url="$(sed -n 's/^ALERT_WEBHOOK_URL=//p' "$file" | tail -n 1)"
done
if [ -n "$url" ]; then
  curl -fsS -m 15 --retry 3 -H 'Content-Type: text/plain; charset=utf-8' --data "$msg" "$url" >/dev/null
fi
