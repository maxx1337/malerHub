#!/usr/bin/env bash
# Betreiber-Skripte auf dem Server, im Einmal-Container "migrate" (Owner-Rolle, ohne pnpm/Netz):
#   infra/scripts/tool.sh invite --tenant <slug> --new-admin "Name"     Einladungslink (erster Admin)
#   infra/scripts/tool.sh invite --tenant <slug> --email <mail>
#   ENTRA_CLIENT_SECRET=… infra/scripts/tool.sh entra …                   Microsoft-Anmeldung einrichten
#   infra/scripts/tool.sh import-key …                                    API-Schlüssel für den Sync-Dienst
#   infra/scripts/tool.sh operator --new "Name"                           Betreiber-Konto + Einladungslink (ADR 0021)
# Optionen: siehe die jeweiligen Skripte in packages/auth/scripts bzw. packages/db/scripts.
# Respektiert COMPOSE_PROJECT_NAME/COMPOSE_FILE/COMPOSE_ENV_FILES (so ruft ihn auch der Smoke-Test).
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  invite) dir=/repo/packages/auth script=scripts/create-invite.ts ;;
  entra) dir=/repo/packages/auth script=scripts/configure-entra.ts ;;
  import-key) dir=/repo/packages/db script=scripts/import-key.ts ;;
  operator) dir=/repo/packages/auth script=scripts/operator.ts ;;
  *)
    echo "Aufruf: tool.sh invite|entra|import-key|operator [optionen]" >&2
    exit 2
    ;;
esac
shift
# ENTRA_CLIENT_SECRET nur aus der aufrufenden Shell durchreichen, nie in einer Datei speichern.
exec docker compose --profile tools run --rm -T --no-deps -e ENTRA_CLIENT_SECRET -w "$dir" migrate \
  /repo/node_modules/.bin/tsx "$script" "$@"
