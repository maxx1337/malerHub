#!/usr/bin/env bash
# Nur beim allerersten Start (leeres Datenverzeichnis): Rollen und Datenbank anlegen.
set -euo pipefail
mh-db-roles
