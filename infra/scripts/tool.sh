#!/usr/bin/env bash
# Betreiber-Skripte auf dem Server, im Einmal-Container "migrate" (Owner-Rolle, ohne pnpm/Netz):
#   infra/scripts/tool.sh invite --tenant <slug> --new-admin "Name"     Einladungslink (erster Admin)
#   infra/scripts/tool.sh invite --tenant <slug> --email <mail>
#   ENTRA_CLIENT_SECRET=… infra/scripts/tool.sh entra …                   Microsoft-Anmeldung einrichten
#   infra/scripts/tool.sh import-key …                                    API-Schlüssel für den Sync-Dienst
#   infra/scripts/tool.sh operator --new "Name"                           Betreiber-Konto + Einladungslink (ADR 0021)
#   infra/scripts/tool.sh module --tenant <slug> --enable <id>             Modul ein-/ausschalten
# Optionen: siehe die jeweiligen Skripte in packages/auth/scripts bzw. packages/db/scripts
# (im Image gebündelt unter /tools/scripts, siehe infra/web/Dockerfile).
# Respektiert COMPOSE_PROJECT_NAME/COMPOSE_FILE/COMPOSE_ENV_FILES (so ruft ihn auch der Smoke-Test).
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  invite) script=create-invite ;;
  entra) script=configure-entra ;;
  import-key | module) script="$1" ;;
  operator) script=operator ;;
  *)
    echo "Aufruf: tool.sh invite|entra|import-key|module|operator [optionen]" >&2
    exit 2
    ;;
esac
shift
# ENTRA_CLIENT_SECRET nur aus der aufrufenden Shell durchreichen, nie in einer Datei speichern.
exec docker compose --profile tools run --rm -T --no-deps -e ENTRA_CLIENT_SECRET migrate \
  node "scripts/$script.mjs" "$@"
