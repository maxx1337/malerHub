#!/usr/bin/env bash
# Einladungslink auf dem Server erzeugen (Betreiber), z. B. für den ersten Admin eines Betriebs:
#   infra/scripts/invite.sh --tenant <slug> --email <mail>
#   infra/scripts/invite.sh --tenant <slug> --new-admin "Name"
# Läuft im Einmal-Container "migrate" (Owner-Rolle); Optionen siehe packages/auth/scripts/create-invite.ts.
set -euo pipefail
cd "$(dirname "$0")/.."
exec docker compose --profile tools run --rm -T -w /repo/packages/auth migrate \
  /repo/node_modules/.bin/tsx scripts/create-invite.ts "$@"
