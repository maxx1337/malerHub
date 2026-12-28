#!/usr/bin/env bash
# Test für infra/server/check-logs.sh mit erfundenen Konfigurationen. Braucht logrotate und systemd-analyze.
set -euo pipefail
umask 022
cd "$(dirname "$0")/.."
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/var/log" "$T/etc/systemd/journald.conf.d"
touch "$T/var/log/auth.log" "$T/var/log/syslog" "$T/var/log/wtmp"
failed=0

# erwartet <ok|fehler> <Name> <logrotate-Optionen> <journald-Zeilen> [Dateien]
erwartet() {
  local soll="$1" name="$2" ist=ok
  printf '%s\n{\n%b\n}\n' "${5:-$T/var/log/syslog
$T/var/log/auth.log
$T/var/log/wtmp}" "$3" >"$T/etc/logrotate.conf"
  printf '[Journal]\n%b\n' "$4" >"$T/etc/systemd/journald.conf.d/retention.conf"
  server/check-logs.sh "$T" >"$T/out" 2>&1 || ist=fehler
  if [ "$ist" = "$soll" ]; then echo "ok      $name"; else
    echo "FEHLER  $name: $ist statt $soll"; cat "$T/out"; failed=1
  fi
}
gut="daily\nrotate 13\nifempty"
journal="MaxRetentionSec=13day\nMaxFileSec=1day"
erwartet ok "täglich, 13 Dateien, journald 13 + 1 Tag" "$gut" "$journal"
erwartet fehler "wöchentlich mit 13 Dateien" "weekly\nrotate 13\nifempty" "$journal"
erwartet fehler "monatlich" "monthly\nrotate 1\nifempty" "$journal"
erwartet fehler "zu viele Dateien" "daily\nrotate 14\nifempty" "$journal"
erwartet fehler "leere Dateien bleiben liegen" "daily\nrotate 13\nnotifempty" "$journal"
erwartet fehler "Mindestgröße" "$gut\nminsize 1M" "$journal"
erwartet fehler "nur nach Größe" "$gut\nsize 1M" "$journal"
erwartet fehler "eine Datei ohne Regel" "$gut" "$journal" "$T/var/log/syslog"
erwartet fehler "journald ohne Grenze" "$gut" "Storage=persistent"
erwartet fehler "journald: Datei läuft einen Monat (Standard)" "$gut" "MaxRetentionSec=13day"
erwartet fehler "journald: zu lange" "$gut" "MaxRetentionSec=1month\nMaxFileSec=1day"
erwartet fehler "journald: spätere Zeile hebt die Grenze auf" "$gut" "$journal\nMaxRetentionSec=0"
exit "$failed"
