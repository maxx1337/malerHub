#!/usr/bin/env bash
# Entsperrt den verschlüsselten Speicher (LUKS in einer Containerdatei). Auf dem Server
# /usr/local/sbin/storage-unlock, eingerichtet von setup-storage.sh. Gibt nie Schlüssel aus.
#   storage-unlock --wait            wartet auf die Freigabe durch den Tang-Server (Dienst storage-unlock)
#   storage-unlock --passphrase      von Hand mit dem Notfall-Passwort
#   storage-unlock --check           prüft, ob die Freigabe gerade möglich wäre, entsperrt nichts
#   storage-unlock --reboot-if-required   wie --check, startet danach neu, falls ein Update es verlangt (Timer)
set -euo pipefail
image=/var/lib/luks/storage.img
name=storage
retry=30

[ "$(id -u)" = "0" ] || { echo "als root ausführen (sudo)." >&2; exit 1; }
[ -f "$image" ] || { echo "$image fehlt. Erst setup-storage.sh ausführen." >&2; exit 1; }

is_open() { [ -e "/dev/mapper/$name" ]; }

# Gibt den Schlüssel auf stdout aus, darum nur in einer Pipe verwenden. Ohne Zeitgrenze hinge der Abruf
# minutenlang, wenn eine Firewall die Pakete verwirft.
tang_key() {
  local slot
  for slot in $(clevis luks list -d "$image" | cut -d: -f1); do
    timeout 20 clevis luks pass -d "$image" -s "$slot" 2>/dev/null && return 0
  done
  return 1
}

open_storage() { # Schlüssel kommt von stdin
  local loop status=0
  loop="$(losetup --find --show --direct-io=on "$image")"
  cryptsetup open --type luks2 --key-file - "$loop" "$name" || status=$?
  # Ist der Speicher offen, gibt der Kernel das Loop-Gerät damit erst beim Schließen frei.
  losetup -d "$loop"
  return "$status"
}

check() {
  local try
  for try in 1 2 3; do
    if tang_key | cryptsetup open --test-passphrase --key-file - "$image" 2>/dev/null; then return 0; fi
    [ "$try" = 3 ] || sleep 5
  done
  return 1
}

case "${1:-}" in
  --wait)
    # Bleibt so lange im Start, bis der Speicher offen ist. Docker und die Einhängepunkte warten darauf und laufen
    # danach ohne Eingriff an, auch wenn jemand von Hand entsperrt hat.
    for ((try = 1; ; try++)); do
      is_open && { echo "Speicher ist entsperrt."; exit 0; }
      if tang_key 2>/dev/null | open_storage 2>/dev/null; then
        echo "Speicher über den Tang-Server entsperrt (Versuch $try)."
        exit 0
      fi
      # Erster Versuch und dann etwa alle fünf Minuten ins Protokoll.
      [ $((try % 10)) != 1 ] || echo "Keine Freigabe durch den Tang-Server (Versuch $try), weiter alle $retry s. Von Hand: sudo storage-unlock --passphrase" >&2
      sleep "$retry"
    done
    ;;
  --passphrase)
    is_open && { echo "Speicher ist schon entsperrt."; exit 0; }
    IFS= read -rsp "Notfall-Passwort: " passphrase || true
    echo
    printf '%s' "$passphrase" | open_storage || { echo "Nicht entsperrt." >&2; exit 1; }
    echo "Entsperrt. Docker und die App starten innerhalb von $retry Sekunden von selbst."
    ;;
  --check)
    check || { echo "Keine Freigabe durch den Tang-Server." >&2; exit 1; }
    echo "Freigabe durch den Tang-Server möglich."
    ;;
  --reboot-if-required)
    # Einziger automatischer Neustart auf diesem Server. Die Freigabe wird jeden Abend geprüft, auch ohne Bedarf:
    # Dann fällt ein toter Tang-Server auf, bevor ein Update den Neustart braucht.
    check || { echo "Keine Freigabe durch den Tang-Server, kein Neustart. Neuer Versuch am nächsten Abend." >&2; exit 1; }
    [ -e /run/reboot-required ] || { echo "Freigabe möglich, kein Neustart nötig."; exit 0; }
    echo "Freigabe möglich, Neustart wegen Updates."
    systemctl reboot
    ;;
  *) sed -n '2,8s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
