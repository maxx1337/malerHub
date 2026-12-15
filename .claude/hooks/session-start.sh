#!/usr/bin/env bash
# Code-Intelligenz für Claude Code: TypeScript-LSP + CodeGraph-Index.
# Lokal einmalig von Hand installieren (siehe AGENTS.md); in Cloud-Sessions
# (frischer Container) erledigt das dieser Hook automatisch.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

if ! command -v typescript-language-server >/dev/null 2>&1; then
  npm install -g --silent typescript-language-server@5 typescript@6 >/dev/null 2>&1 || true
fi

# Index lokal unter .codegraph/ (gitignored), Telemetrie aus.
if [ ! -d .codegraph ]; then
  CODEGRAPH_TELEMETRY=0 npx -y @colbymchenry/codegraph@1.6.7 init -y . >/dev/null 2>&1 || true
fi
