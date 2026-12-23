#!/usr/bin/env bash
# Scheitert, wenn eine Platte zu voll wird. Auf dem Server /usr/local/sbin/disk-check (Timer disk-check):
#   disk-check [grenze-in-prozent]     Standard: 80
set -euo pipefail
limit="${1:-80}"
full="$(df --local --output=pcent,target -x tmpfs -x devtmpfs -x overlay -x squashfs -x efivarfs |
  awk -v limit="$limit" 'NR > 1 && $1 + 0 >= limit')"
[ -z "$full" ] || { printf 'Belegung ab %s %%:\n%s\n' "$limit" "$full" >&2; exit 1; }
