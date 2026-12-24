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
# shellcheck disable=SC2329 # Aufruf über check
logs_14_days() {
  local file
  for file in rsyslog fail2ban wtmp btmp; do
    [ ! -e "/etc/logrotate.d/$file" ] || grep -qx "[[:space:]]*rotate 13" "/etc/logrotate.d/$file" || return 1
  done
}
check "Protokolle mit IP-Adressen: 14 Tage" logs_14_days
check "Zeitzone Europe/Berlin" test "$(timedatectl show -p Timezone --value)" = "Europe/Berlin"

# Alles außer 80/443/SSH hält die Firewall zu; hier fällt auf, was trotzdem auf allen Adressen lauscht.
ssh_ports="$(awk '$1 == "port" { print $2 }' <<<"$ssh_config" | paste -sd'|')"
open="$(ss -Hltn | awk '{ print $4 }' | grep -vE '^(127\.|\[::1\])' | sed 's/.*://' | sort -un |
  grep -vxE "80|443|${ssh_ports:-22}" | paste -sd' ')"
if [ -z "$open" ]; then ok "keine weiteren offenen Ports"; else bad "weitere lauschende TCP-Ports: $open"; fi

# --- MalerHub (nur, wenn eingerichtet) ---
for dir in /opt/malerhub /opt/malerhub-staging; do
  for file in "$dir/infra/.env" "$dir/infra/app.env"; do
    [ -e "$file" ] || continue
    check "Rechte 600: $file" test "$(stat -c %a "$file")" = "600"
  done
done
if [ -e /opt/malerhub/infra/.env ]; then
  for timer in backup-full backup-diff dump restore-test; do
    check "Timer malerhub-$timer aktiv" systemctl is-active "malerhub-$timer.timer"
  done
fi
if [ -e /etc/systemd/system/disk-check.service.d/override.conf ]; then
  check "Alarm bei voller Platte eingerichtet" systemctl cat malerhub-alert@disk-check.service
fi
for name in $(docker ps -a --filter name=^malerhub --format '{{.Names}}'); do
  state="$(docker inspect -f '{{.State.Status}}{{with .State.Health}} {{.Status}}{{end}}' "$name")"
  case "$state" in running | "running healthy") ok "Container $name" ;; *) bad "Container $name: $state" ;; esac
done
failed_units="$(systemctl list-units --failed --plain --no-legend | awk '{ print $1 }' | paste -sd' ')"
if [ -z "$failed_units" ]; then ok "keine gescheiterten Dienste"; else bad "gescheiterte Dienste: $failed_units"; fi
if [ -e /var/run/reboot-required ]; then echo "Hinweis Neustart nötig (Updates), automatisch um 22:00."; fi
exit "$failed"
