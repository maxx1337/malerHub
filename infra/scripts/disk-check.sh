#!/usr/bin/env bash
# Warnt, wenn eine Platte zu voll wird (Timer malerhub-disk-check, Alarm über OnFailure):
#   infra/scripts/disk-check.sh [grenze-in-prozent]     Standard: 80
set -euo pipefail
limit="${1:-80}"
full="$(df --local --output=pcent,target -x tmpfs -x devtmpfs -x overlay -x squashfs -x efivarfs |
  awk -v limit="$limit" 'NR > 1 && $1 + 0 >= limit')"
[ -z "$full" ] || { printf 'Belegung ab %s %%:\n%s\n' "$limit" "$full" >&2; exit 1; }
