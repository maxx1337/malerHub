#!/usr/bin/env bash
# Prüft, ob Protokolle mit IP-Adressen höchstens 14 Tage bleiben. Ausgewertet wird, was logrotate und journald
# wirklich lesen, nicht der Text einzelner Dateien. Ändert nichts. Aufruf durch check.sh:
#   check-logs.sh [wurzelordner]      (Ordner nur für infra/test/check-logs.sh)
set -euo pipefail
root="${1:-}"
max_days=14
failed=0
bad() { echo "$1" >&2; failed=1; }

# --- /var/log: täglich, auch wenn leer, höchstens 13 alte Dateien plus die laufende ---
# "logrotate -d" nennt je Muster die Dateien und danach "after 1 days", "(13 rotations)" und "empty log files are
# rotated", je nach Version in anderer Reihenfolge und auf mehrere Zeilen verteilt. Hier je Muster eine Zeile.
patterns="$(LC_ALL=C logrotate -d "$root/etc/logrotate.conf" 2>&1 | awk '
  /^rotating pattern:/ { text = ""; open = 1 }
  open && /^considering log/ { print text " "; open = 0 }
  open { text = text " " $0 }')" || bad "logrotate lässt sich nicht auswerten"
for name in auth.log syslog fail2ban.log wtmp btmp; do
  file="$root/var/log/$name"
  [ -e "$file" ] || continue
  rule="$(grep -F -- " $file " <<<"$patterns" || true)"
  if [ -z "$rule" ]; then
    bad "$name: wird nicht rotiert"
  elif [[ "$rule" != *" after 1 days "* ]]; then
    bad "$name: wird nicht täglich rotiert"
  elif ! [[ "$rule" =~ \(([0-9]+)\ rotations\) ]]; then
    bad "$name: Anzahl alter Dateien unbekannt"
  elif [ "${BASH_REMATCH[1]}" -ge "$max_days" ]; then
    bad "$name: ${BASH_REMATCH[1]} alte Dateien statt höchstens $((max_days - 1))"
  elif [[ "$rule" != *"empty log files are rotated"* || "$rule" == *"only log files"* ]]; then
    bad "$name: kleine oder leere Dateien werden nicht rotiert, alte bleiben liegen"
  fi
done

# --- journald: gelöscht werden nur abgeschlossene Dateien, deshalb zählt deren Laufzeit mit ---
journald="$(systemd-analyze ${root:+--root="$root"} cat-config systemd/journald.conf)" ||
  bad "journald-Konfiguration lässt sich nicht lesen"
micros() { # micros <Einstellung> <Standard>: wirksamer Wert (der letzte gewinnt) in Mikrosekunden
  local value
  value="$(sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" <<<"$journald" | tail -n 1)"
  LC_ALL=C systemd-analyze timespan "${value:-$2}" | awk '$1 ~ /s:$/ { print $2; exit }'
}
retention="$(micros MaxRetentionSec 0)"
per_file="$(micros MaxFileSec 1month)"
# 0 heißt bei beiden: keine Grenze.
if [ "${retention:-0}" = "0" ] || [ "${per_file:-0}" = "0" ] ||
  [ $((retention + per_file)) -gt $((max_days * 86400 * 1000000)) ]; then
  bad "journald: MaxRetentionSec plus MaxFileSec sind mehr als $max_days Tage"
fi
exit "$failed"
