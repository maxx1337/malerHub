#!/usr/bin/env bash
# Prüft Härtung und Betrieb des Servers, ändert nichts. Gibt keine Secrets und keine IP-Adressen aus:
#   sudo infra/server/check.sh
set -uo pipefail
[ "$(id -u)" = "0" ] || { echo "als root ausführen (sudo)." >&2; exit 2; }

failed=0
ok() { echo "ok      $1"; }
bad() { echo "FEHLER  $1"; failed=1; }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else bad "$name"; fi; }

ssh_config="$(sshd -T 2>/dev/null)"
# shellcheck disable=SC2329 # Aufruf über check
ssh_is() { grep -qx "$1" <<<"$ssh_config"; }
check "SSH: keine Passwörter" ssh_is "passwordauthentication no"
check "SSH: keine Tastatur-Anmeldung" ssh_is "kbdinteractiveauthentication no"
check "SSH: kein root" ssh_is "permitrootlogin no"
# Die Vorlage des Pakets hat dieselben Namen, lässt aber alles durch: darum die Regeln selbst prüfen.
# shellcheck disable=SC2329 # Aufruf über check
firewall_drops() {
  grep -q "hook input .*policy drop;" <<<"$(nft list chain inet filter input)" &&
    grep -qxE "[[:space:]]*drop" <<<"$(nft list chain inet filter forward)"
}
check "Firewall sperrt eingehend und vor Docker" firewall_drops
for unit in nftables docker fail2ban unattended-upgrades disk-check.timer; do
  check "Dienst $unit läuft" systemctl is-active "$unit"
  check "Dienst $unit startet automatisch" systemctl is-enabled "$unit"
done
check "fail2ban überwacht SSH" fail2ban-client status sshd
[ -n "$(swapon --show --noheadings)" ] || echo "Hinweis keine Auslagerungsdatei, Builds brauchen dann mehr RAM"
check "Protokolle mit IP-Adressen: höchstens 14 Tage" "$(dirname "$0")/check-logs.sh"
check "Zeitzone Europe/Berlin" test "$(timedatectl show -p Timezone --value)" = "Europe/Berlin"

# --- Tang (nur Monitoring-Server, setup-tang.sh) ---
tang_port=""
if [ -e /etc/nftables.d/tang.nft ]; then
  tang_port="$(sed -n 's/^ListenStream=\(..*\)/\1/p' /etc/systemd/system/tangd.socket.d/override.conf)"
  check "Tang läuft" systemctl is-active tangd.socket
  check "Tang startet automatisch" systemctl is-enabled tangd.socket
  # shellcheck disable=SC2329 # Aufruf über check
  tang_restricted() {
    local rules
    rules="$(nft list chain inet filter input | grep -w "dport $tang_port")" && ! grep -qv saddr <<<"$rules"
  }
  check "Tang nur für den App-Server erreichbar" tang_restricted
fi

# Alles außer 80/443/SSH hält die Firewall zu; hier fällt auf, was trotzdem auf allen Adressen lauscht.
ssh_ports="$(awk '$1 == "port" { print $2 }' <<<"$ssh_config" | paste -sd'|')"
open="$(ss -Hltn | awk '{ print $4 }' | grep -vE '^(127\.|\[::1\])' | sed 's/.*://' | sort -un |
  grep -vxE "80|443|${ssh_ports:-22}${tang_port:+|$tang_port}" | paste -sd' ')"
if [ -z "$open" ]; then ok "keine weiteren offenen Ports"; else bad "weitere lauschende TCP-Ports: $open"; fi

# --- Verschlüsselter Speicher (App-Server, setup-storage.sh) ---
locked=0
if [ -e /var/lib/luks/storage.img ]; then
  if [ ! -e /dev/mapper/storage ]; then
    bad "Speicher ist gesperrt, Docker und App warten. Entsperren: sudo storage-unlock --passphrase"
    locked=1
  else
    # shellcheck disable=SC2329 # Aufruf über check
    encrypted() { [ "$(findmnt -n -o SOURCE --mountpoint "$1")" = "/dev/mapper/storage[/$(tr / - <<<"${1#/}")]" ]; }
    # shellcheck disable=SC2329 # Aufruf über check
    is_luks() { grep -qE "type: +LUKS2" <<<"$(cryptsetup status storage)"; }
    check "Speicher mit LUKS verschlüsselt" is_luks
    for dir in /var/lib/docker /var/lib/containerd /opt /etc/malerhub /var/lib/malerhub /home/malerhub; do
      check "Verschlüsselt: $dir" encrypted "$dir"
    done
  fi
  check "Freigabe durch den Tang-Server" storage-unlock --check
  # Ein Platz für das Notfall-Passwort, mindestens einer für Tang.
  # shellcheck disable=SC2329 # Aufruf über check
  has_passphrase() {
    local all tang
    all="$(cryptsetup luksDump --dump-json-metadata /var/lib/luks/storage.img | jq '.keyslots | length')"
    tang="$(clevis luks list -d /var/lib/luks/storage.img | wc -l)"
    [ "$tang" -ge 1 ] && [ "$all" -gt "$tang" ]
  }
  check "Notfall-Passwort hinterlegt" has_passphrase
  # shellcheck disable=SC2329 # Aufruf über check
  docker_waits() {
    local service
    for service in docker containerd; do
      grep -qw /var/lib/docker <<<"$(systemctl show -p RequiresMountsFor --value "$service")" || return 1
    done
  }
  check "Docker startet nur mit eingehängtem Speicher" docker_waits
  check "Speicher wird beim Start entsperrt" systemctl is-enabled storage-unlock
  check "Neustart nur nach Prüfung der Freigabe" systemctl is-active storage-reboot.timer
  # shellcheck disable=SC2329 # Aufruf über check
  no_other_reboot() { grep -qx 'Unattended-Upgrade::Automatic-Reboot "false";' <<<"$(apt-config dump Unattended-Upgrade::Automatic-Reboot)"; }
  check "kein eigener Neustart durch unattended-upgrades" no_other_reboot
  plain_swap="$(swapon --show=NAME --noheadings | grep -vE '^(/srv/storage/|/dev/zram)' || true)"
  check "Auslagerung nur verschlüsselt" test -z "$plain_swap"
  # shellcheck disable=SC2329 # Aufruf über check
  no_dumps() { [ "$(cat /proc/sys/kernel/core_pattern)" = "|/bin/false" ] && [ "$(cat /sys/kernel/kexec_crash_loaded 2>/dev/null || echo 0)" = "0" ]; }
  check "keine Speicherabbilder nach Abstürzen" no_dumps
  if systemctl is-active -q qemu-guest-agent; then bad "qemu-guest-agent läuft, kann Snapshots mit der Containerdatei blockieren"; fi
  for file in /root/luks-header-backup.img /home/*/luks-header-backup.img; do
    [ ! -e "$file" ] || echo "Hinweis Sicherung des LUKS-Headers liegt noch auf dem Server: offline ablegen, dann löschen ($file)"
  done
elif [ -e /opt/malerhub/infra/.env ] || [ -e /opt/malerhub-staging/infra/.env ]; then
  bad "Speicher ist nicht verschlüsselt (setup-storage.sh)"
fi

# --- MalerHub (nur, wenn eingerichtet) ---
for dir in /opt/malerhub*; do
  for file in "$dir/infra/.env" "$dir/infra/app.env" "$dir/infra/proxy/.env"; do
    [ -e "$file" ] || continue
    check "Rechte 600: $file" test "$(stat -c %a "$file")" = "600"
  done
done
if [ -e /etc/malerhub/github-token ]; then
  check "Rechte 640: /etc/malerhub/github-token" test "$(stat -c '%a %U %G' /etc/malerhub/github-token)" = "640 root malerhub"
fi
if [ -e /opt/malerhub/infra/.env ]; then
  for timer in backup-full backup-diff dump restore-test; do
    check "Timer malerhub-$timer aktiv" systemctl is-active "malerhub-$timer.timer"
  done
fi
if [ -e /etc/systemd/system/disk-check.service.d/override.conf ]; then
  check "Alarm bei voller Platte eingerichtet" systemctl cat malerhub-alert@disk-check.service
fi
# Bei gesperrtem Speicher würde "docker" hier hängen: Der Aufruf wartet auf den Start des Dienstes.
[ "$locked" = 1 ] || for name in $(docker ps -a --filter name=^malerhub --format '{{.Names}}'); do
  state="$(docker inspect -f '{{.State.Status}}{{with .State.Health}} {{.Status}}{{end}}' "$name")"
  case "$state" in running | "running healthy") ok "Container $name" ;; *) bad "Container $name: $state" ;; esac
done
failed_units="$(systemctl list-units --failed --plain --no-legend | awk '{ print $1 }' | paste -sd' ')"
if [ -z "$failed_units" ]; then ok "keine gescheiterten Dienste"; else bad "gescheiterte Dienste: $failed_units"; fi
if [ -e /var/run/reboot-required ]; then echo "Hinweis Neustart nötig (Updates), automatisch um 22:00."; fi
exit "$failed"
