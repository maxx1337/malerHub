#!/usr/bin/env bash
# Grundeinrichtung und Härtung eines frischen Servers (Ubuntu LTS oder Debian), unabhängig von MalerHub.
# Jede Einstellung liegt am Standardort des jeweiligen Dienstes (Übersicht: docs/operations.md, „Was liegt
# wo?“). Was MalerHub selbst braucht, legt danach setup-malerhub.sh an. Idempotent, als root:
#   sudo ADMIN_USER=ubuntu infra/server/setup.sh
#   sudo ADMIN_USER=ubuntu SSH_ALLOW_FROM="203.0.113.7 2001:db8::/64" infra/server/setup.sh
#
#   ADMIN_USER      vorhandener Benutzer mit sudo und hinterlegtem SSH-Schlüssel (Pflicht)
#   SSH_ALLOW_FROM  nur diese Adressen/Netze dürfen SSH (leer = alle, nur mit Schlüssel)
#   SWAP_GB         Größe der Auslagerungsdatei, Standard 4, 0 = keine
#
# Bricht ab, bevor etwas geändert wird, wenn ADMIN_USER keinen Schlüssel hat (sonst sperrt man sich aus).
# Danach die offene Sitzung behalten und in einem ZWEITEN Fenster die Anmeldung testen.
# Anleitung: docs/operations.md, „Server einrichten“. Prüfen: infra/server/check.sh
set -euo pipefail
umask 022

SSH_ALLOW_FROM="${SSH_ALLOW_FROM:-}"
SWAP_GB="${SWAP_GB:-4}"
here="$(cd "$(dirname "$0")" && pwd)"
note="# Angelegt von infra/server/setup.sh. Ein erneuter Lauf überschreibt Änderungen an dieser Datei."

step() { printf '\n==> %s\n' "$*"; }
die() { echo "ABBRUCH: $*" >&2; exit 1; }

# --- Vorprüfungen (noch keine Änderung) -------------------------------------------------------
[ "$(id -u)" = "0" ] || die "als root ausführen (sudo)."
# shellcheck source=/dev/null
. /etc/os-release
case "$ID" in ubuntu | debian) ;; *) die "nur Ubuntu oder Debian, gefunden: $ID" ;; esac
[ -n "${ADMIN_USER:-}" ] || die "ADMIN_USER fehlt, z. B. sudo ADMIN_USER=ubuntu $0"
[ "$ADMIN_USER" != "root" ] || die "ADMIN_USER muss ein eigener Benutzer sein, nicht root."
admin_home="$(getent passwd "$ADMIN_USER" | cut -d: -f6)"
[ -n "$admin_home" ] || die "Benutzer $ADMIN_USER gibt es nicht."
[[ " $(id -nG "$ADMIN_USER") " =~ \ (sudo|admin)\  ]] || die "$ADMIN_USER ist nicht in der Gruppe sudo."
ssh-keygen -lf "$admin_home/.ssh/authorized_keys" >/dev/null 2>&1 ||
  die "kein gültiger SSH-Schlüssel in $admin_home/.ssh/authorized_keys. Erst hinterlegen (ssh-copy-id) und testen."
[[ "$SWAP_GB" =~ ^[0-9]+$ ]] || die "SWAP_GB muss eine Zahl sein."
# Mit setup-storage.sh eingerichtet: Docker wartet auf den Speicher, die Auslagerungsdatei liegt darin.
storage=/var/lib/luks/storage.img
if [ -e "$storage" ] && ! mountpoint -q /var/lib/docker; then die "der verschlüsselte Speicher ist gesperrt. Erst: sudo storage-unlock --passphrase"; fi
allow4=()
allow6=()
if [ -n "$SSH_ALLOW_FROM" ]; then
  command -v python3 >/dev/null || die "SSH_ALLOW_FROM braucht python3: apt-get install python3"
  # Prüft die Adressen und fasst überlappende Netze zusammen, die nftables sonst ablehnt.
  SSH_ALLOW_FROM="$(python3 -I - "$SSH_ALLOW_FROM" 2>/dev/null <<'PY'
import ipaddress, sys
nets = [ipaddress.ip_network(n, strict=False) for n in sys.argv[1].split()]
for version in (4, 6):
    print(*ipaddress.collapse_addresses(n for n in nets if n.version == version))
PY
  )" || die "SSH_ALLOW_FROM enthält eine ungültige Adresse."
  SSH_ALLOW_FROM="$(xargs <<<"$SSH_ALLOW_FROM")"
  [ -n "$SSH_ALLOW_FROM" ] || die "SSH_ALLOW_FROM enthält keine Adresse."
fi
for net in $SSH_ALLOW_FROM; do
  if [[ "$net" == *:* ]]; then allow6+=("$net"); else allow4+=("$net"); fi
done

step "Pakete und Zeitzone"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get install -y -q ca-certificates curl git jq age gnupg openssl iproute2 logrotate nftables fail2ban python3-systemd unattended-upgrades
timedatectl set-timezone Europe/Berlin

step "Docker Engine aus dem offiziellen Repo"
install -d -m 0755 /etc/apt/keyrings
key="$(mktemp)"
curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o "$key"
# Fingerabdruck laut docs.docker.com, damit kein fremder Schlüssel untergeschoben wird.
fingerprint="$(gpg --show-keys --with-colons "$key" 2>/dev/null | awk -F: '$1 == "fpr" { print $10; exit }')"
[ "$fingerprint" = "9DC858229FC7DD38854AE2D88D81803C0EBFCD88" ] || die "Docker-Schlüssel hat einen fremden Fingerabdruck."
install -m 0644 "$key" /etc/apt/keyrings/docker.asc
rm -f "$key"
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
  >/etc/apt/sources.list.d/docker.list
install -d /etc/docker
cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true
}
JSON
apt-get update -q
apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable -q docker
systemctl reload-or-restart docker

step "Auslagerungsdatei"
if [ ! -e "$storage" ] && [ "$SWAP_GB" != "0" ] && [ -z "$(swapon --show --noheadings)" ]; then
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

step "Kernel-Einstellungen"
cat >/etc/sysctl.d/90-hardening.conf <<CONF
$note
vm.swappiness = 10
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.unprivileged_bpf_disabled = 1
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
CONF
# Fehlt ein Wert im Kernel (z. B. IPv6 abgeschaltet), trotzdem weiter: SSH und Firewall kommen erst noch.
sysctl -q --system >/dev/null || echo "Hinweis: Nicht alle Kernel-Einstellungen ließen sich setzen (siehe oben)."

step "Automatische Sicherheitsupdates"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
# Neustart nur, wenn ein Update ihn verlangt (meist Kernel). Einspielen ab 21:00, Neustart um 22:00: Geht etwas
# schief, bleibt die Nacht zum Beheben, und die Backups (01:30 bis 05:00) laufen schon auf dem neuen Stand.
# 50unattended-upgrades gehört dem Paket, eigene Werte stehen in einer später gelesenen Datei daneben.
cat >/etc/apt/apt.conf.d/52unattended-upgrades-local <<CONF
$note
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:00";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
CONF
# Ubuntu und Debian spielen Updates sonst zwischen 6 und 7 Uhr ein, also kurz vor Arbeitsbeginn.
install -d /etc/systemd/system/apt-daily-upgrade.timer.d
cat >/etc/systemd/system/apt-daily-upgrade.timer.d/override.conf <<CONF
$note
[Timer]
OnCalendar=
OnCalendar=*-*-* 21:00
RandomizedDelaySec=15m
CONF
systemctl daemon-reload
systemctl restart apt-daily-upgrade.timer
systemctl enable -q --now unattended-upgrades

step "Protokolle: 14 Tage (enthalten IP-Adressen von SSH-Zugriffen)"
install -d /etc/systemd/journald.conf.d
cat >/etc/systemd/journald.conf.d/retention.conf <<CONF
$note
[Journal]
Storage=persistent
# Gelöscht werden nur abgeschlossene Dateien: täglich eine neue (Standard wäre monatlich), dann 13 Tage.
MaxRetentionSec=13day
MaxFileSec=1day
SystemMaxUse=1G
CONF
systemctl restart systemd-journald
# auth.log, fail2ban.log und die Anmeldelisten rotieren über die Dateien ihrer Pakete, Standard sind vier Wochen
# und mehr. Hier täglich, 13 alte plus die laufende Datei. ifempty: sonst bleiben alte Dateien liegen.
for file in rsyslog fail2ban wtmp btmp; do
  file="/etc/logrotate.d/$file"
  [ -e "$file" ] || continue
  sed -i -E 's/^([[:space:]]*)(weekly|monthly)$/\1daily/; s/^([[:space:]]*)rotate [0-9]+$/\1rotate 13/
    s/^([[:space:]]*)notifempty$/\1ifempty/; /^[[:space:]]*minsize /d' "$file"
done

step "SSH: nur Schlüssel, kein root, nur $ADMIN_USER"
# 00-: Bei sshd gilt der erste Wert, die Datei von cloud-init (50-) erlaubt oft Passwörter.
cat >/etc/ssh/sshd_config.d/00-hardening.conf <<CONF
$note
PermitRootLogin no
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
AuthenticationMethods publickey
AllowUsers $ADMIN_USER
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
CONF
# Arbeitsordner von sshd, fehlt nach einem Start bis zur ersten Verbindung. Ohne ihn scheitert "sshd -t".
install -d -m 0755 /run/sshd
sshd -t || { rm -f /etc/ssh/sshd_config.d/00-hardening.conf; die "sshd lehnt die Konfiguration ab, zurückgenommen."; }
effective="$(sshd -T -C "user=$ADMIN_USER,host=localhost,addr=127.0.0.1")"
[ "$(grep -cxE '(passwordauthentication|permitrootlogin) no' <<<"$effective")" = "2" ] ||
  die "SSH-Einstellungen greifen nicht. Lädt /etc/ssh/sshd_config den Ordner sshd_config.d?"
systemctl reload-or-restart ssh
mapfile -t ssh_ports < <(awk '$1 == "port" { print $2 }' <<<"$effective" | sort -un)
ports="$(IFS=,; echo "${ssh_ports[*]}")"

step "Firewall (nftables, IPv4 und IPv6): nur 80, 443 und SSH ($ports)"
# Standarddienst nftables mit /etc/nftables.conf statt ufw: Docker veröffentlicht Ports an ufw vorbei. Die
# forward-Kette läuft vor Docker, auch ein versehentlich veröffentlichter Port ist von außen zu.
if command -v ufw >/dev/null; then ufw --force disable >/dev/null; fi
wan="$( (ip -4 route show default; ip -6 route show default) | grep -o 'dev [^ ]*' | cut -d' ' -f2 | sort -u || true)"
[ -n "$wan" ] || die "keine Netzwerkkarte mit Standardroute gefunden."
wan_set="\"${wan//$'\n'/\",\"}\""
ssh_rules=""
if [ -z "$SSH_ALLOW_FROM" ]; then
  ssh_rules="tcp dport { $ports } accept"
else
  [ "${#allow4[@]}" = "0" ] || ssh_rules="ip saddr { $(IFS=,; echo "${allow4[*]}") } tcp dport { $ports } accept"
  [ "${#allow6[@]}" = "0" ] || ssh_rules="$ssh_rules
    ip6 saddr { $(IFS=,; echo "${allow6[*]}") } tcp dport { $ports } accept"
fi
new="$(mktemp)"
cat >"$new" <<NFT
#!/usr/sbin/nft -f
$note
# Bewusst ohne "flush ruleset" (steht in der Vorlage des Pakets): Das würde auch die Regeln von Docker und
# fail2ban löschen. Ersetzt wird nur die eigene Tabelle. Übernehmen: systemctl reload nftables

table inet filter
delete table inet filter
table inet filter {
  chain input {
    type filter hook input priority filter; policy drop;
    ct state established,related accept
    ct state invalid drop
    iif lo accept
    # Container zum Server selbst (z. B. eigene öffentliche Adresse über den Docker-Proxy).
    iifname != { $wan_set } tcp dport { 80, 443 } accept
    meta l4proto { icmp, ipv6-icmp } limit rate 50/second accept
    # Neighbour Discovery nie begrenzen, sonst fällt IPv6 aus.
    icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert, nd-router-advert } accept
    udp sport 67 udp dport 68 accept
    udp dport 546 accept
    tcp dport { 80, 443 } accept
    udp dport 443 accept
    $ssh_rules
  }
  chain forward {
    type filter hook forward priority filter - 10; policy accept;
    iifname != { $wan_set } accept
    ct state established,related accept
    ct original proto-dst { 80, 443 } meta l4proto { tcp, udp } accept
    drop
  }
}
# Zusätzliche Freigaben, z. B. von setup-tang.sh.
include "/etc/nftables.d/*.nft"
NFT
nft -c -f "$new" || { rm -f "$new"; die "Firewall-Regeln ungültig, Firewall nicht geändert."; }
install -m 0755 "$new" /etc/nftables.conf
rm -f "$new"
# Auch beim Stoppen und Neustarten nur die eigene Tabelle entfernen (Standard wäre "flush ruleset").
install -d /etc/systemd/system/nftables.service.d
cat >/etc/systemd/system/nftables.service.d/override.conf <<CONF
$note
[Service]
ExecStop=
ExecStop=/usr/sbin/nft delete table inet filter
CONF
systemctl daemon-reload
systemctl enable -q nftables
if systemctl is-active -q nftables; then systemctl reload nftables; else systemctl start nftables; fi

step "fail2ban für SSH"
cat >/etc/fail2ban/jail.local <<CONF
$note
[DEFAULT]
backend = systemd
banaction = nftables-multiport
banaction_allports = nftables-allports
bantime = 1h
bantime.increment = true
bantime.maxtime = 1w
findtime = 10m
maxretry = 5
ignoreip = 127.0.0.1/8 ::1 $SSH_ALLOW_FROM

[sshd]
enabled = true
port = $ports
CONF
systemctl enable -q fail2ban
systemctl restart fail2ban

step "Warnung bei voller Platte (ab 80 %, alle sechs Stunden)"
install -m 0755 "$here/disk-check.sh" /usr/local/sbin/disk-check
install -m 0644 "$here/disk-check.service" "$here/disk-check.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q --now disk-check.timer

step "Fertig"
cat <<TEXT
Diese Sitzung offen lassen und in einem zweiten Fenster testen: ssh $ADMIN_USER@<server>
Klappt das nicht: sudo rm /etc/ssh/sshd_config.d/00-hardening.conf && sudo systemctl restart ssh
                  sudo systemctl stop nftables
Danach prüfen: sudo infra/server/check.sh
TEXT
[ ! -e /var/run/reboot-required ] || echo "Ein Neustart ist nötig (neuer Kernel): sudo reboot"
