#!/usr/bin/env bash
# Grundeinrichtung und Härtung eines frischen Servers (Ubuntu LTS oder Debian). Idempotent, als root:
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
DEPLOY_USER=malerhub

step() { printf '\n==> %s\n' "$*"; }
die() { echo "ABBRUCH: $*" >&2; exit 1; }

# --- Vorprüfungen (noch keine Änderung) -------------------------------------------------------
[ "$(id -u)" = "0" ] || die "als root ausführen (sudo)."
# shellcheck source=/dev/null
. /etc/os-release
case "$ID" in ubuntu | debian) ;; *) die "nur Ubuntu oder Debian, gefunden: $ID" ;; esac
[ -n "${ADMIN_USER:-}" ] || die "ADMIN_USER fehlt, z. B. sudo ADMIN_USER=ubuntu $0"
[ "$ADMIN_USER" != "root" ] && [ "$ADMIN_USER" != "$DEPLOY_USER" ] ||
  die "ADMIN_USER muss ein eigener Benutzer sein, nicht $ADMIN_USER."
admin_home="$(getent passwd "$ADMIN_USER" | cut -d: -f6)"
[ -n "$admin_home" ] || die "Benutzer $ADMIN_USER gibt es nicht."
[[ " $(id -nG "$ADMIN_USER") " =~ \ (sudo|admin)\  ]] || die "$ADMIN_USER ist nicht in der Gruppe sudo."
ssh-keygen -lf "$admin_home/.ssh/authorized_keys" >/dev/null 2>&1 ||
  die "kein gültiger SSH-Schlüssel in $admin_home/.ssh/authorized_keys. Erst hinterlegen (ssh-copy-id) und testen."
[[ "$SWAP_GB" =~ ^[0-9]+$ ]] || die "SWAP_GB muss eine Zahl sein."
allow4=()
allow6=()
for net in $SSH_ALLOW_FROM; do
  [[ "$net" =~ ^[0-9a-fA-F.:]+(/[0-9]+)?$ ]] || die "SSH_ALLOW_FROM: $net ist keine Adresse."
  if [[ "$net" == *:* ]]; then allow6+=("$net"); else allow4+=("$net"); fi
done

step "Pakete und Zeitzone"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get install -y -q ca-certificates curl git jq age gnupg openssl iproute2 nftables fail2ban python3-systemd unattended-upgrades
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

step "Benutzer $DEPLOY_USER und Ordner"
# Ohne Passwort und ohne SSH: Wechsel nur mit "sudo -iu malerhub". Achtung: Gruppe docker = root-Rechte.
id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0750 /opt/malerhub /opt/malerhub-staging
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0755 /var/lib/malerhub
install -d -m 0755 /etc/malerhub

step "Auslagerungsdatei"
if [ "$SWAP_GB" != "0" ] && [ -z "$(swapon --show --noheadings)" ]; then
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

step "Kernel-Einstellungen"
cat >/etc/sysctl.d/90-malerhub.conf <<'CONF'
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
sysctl -q --system >/dev/null

step "Automatische Sicherheitsupdates"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
# Neustart nur, wenn ein Update ihn verlangt (meist Kernel). Einspielen ab 21:00, Neustart um 22:00: Geht etwas
# schief, bleibt die Nacht zum Beheben, und die Backups (01:30 bis 05:00) laufen schon auf dem neuen Stand.
cat >/etc/apt/apt.conf.d/52malerhub <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:00";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
CONF
# Ubuntu und Debian spielen Updates sonst zwischen 6 und 7 Uhr ein, also kurz vor Arbeitsbeginn.
install -d /etc/systemd/system/apt-daily-upgrade.timer.d
printf '[Timer]\nOnCalendar=\nOnCalendar=*-*-* 21:00\nRandomizedDelaySec=15m\n' \
  >/etc/systemd/system/apt-daily-upgrade.timer.d/malerhub.conf
systemctl daemon-reload
systemctl restart apt-daily-upgrade.timer
systemctl enable -q --now unattended-upgrades

step "Systemprotokoll: 14 Tage (enthält IP-Adressen von SSH-Zugriffen)"
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=persistent\nMaxRetentionSec=14day\nSystemMaxUse=1G\n' >/etc/systemd/journald.conf.d/malerhub.conf
systemctl restart systemd-journald

step "SSH: nur Schlüssel, kein root, nur $ADMIN_USER"
# 00-: Bei sshd gilt der erste Wert, die Datei von cloud-init (50-) erlaubt oft Passwörter.
cat >/etc/ssh/sshd_config.d/00-malerhub.conf <<CONF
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
install -d -m 0755 /run/sshd
sshd -t || { rm -f /etc/ssh/sshd_config.d/00-malerhub.conf; die "sshd lehnt die Konfiguration ab, zurückgenommen."; }
effective="$(sshd -T -C "user=$ADMIN_USER,host=localhost,addr=127.0.0.1")"
[ "$(grep -cxE '(passwordauthentication|permitrootlogin) no' <<<"$effective")" = "2" ] ||
  die "SSH-Einstellungen greifen nicht. Lädt /etc/ssh/sshd_config den Ordner sshd_config.d?"
systemctl reload-or-restart ssh
mapfile -t ssh_ports < <(awk '$1 == "port" { print $2 }' <<<"$effective" | sort -un)
ports="$(IFS=,; echo "${ssh_ports[*]}")"

step "Firewall (nftables, IPv4 und IPv6): nur 80, 443 und SSH ($ports)"
# Eigene Tabelle statt /etc/nftables.conf ("flush ruleset" dort würde die Regeln von Docker löschen)
# und statt ufw (Docker veröffentlicht Ports an ufw vorbei). Die forward-Kette läuft vor Docker: Auch ein
# versehentlich veröffentlichter Port ist von außen zu.
if command -v ufw >/dev/null; then ufw --force disable >/dev/null; fi
systemctl disable -q --now nftables 2>/dev/null || true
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
cat >/etc/malerhub/firewall.nft.neu <<NFT
# Erzeugt von infra/server/setup.sh, nicht von Hand ändern.
table inet malerhub
delete table inet malerhub
table inet malerhub {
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
NFT
nft -c -f /etc/malerhub/firewall.nft.neu || die "Firewall-Regeln ungültig, nichts geändert."
mv /etc/malerhub/firewall.nft.neu /etc/malerhub/firewall.nft
chmod 600 /etc/malerhub/firewall.nft
cat >/etc/systemd/system/malerhub-firewall.service <<'UNIT'
[Unit]
Description=MalerHub: Firewall (nur 80, 443, SSH)
DefaultDependencies=no
Before=network-pre.target docker.service
Wants=network-pre.target
After=local-fs.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/malerhub/firewall.nft
ExecReload=/usr/sbin/nft -f /etc/malerhub/firewall.nft

[Install]
WantedBy=sysinit.target
UNIT
systemctl daemon-reload
systemctl enable -q malerhub-firewall
systemctl restart malerhub-firewall

step "fail2ban für SSH"
cat >/etc/fail2ban/jail.d/malerhub.local <<CONF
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

step "Fertig"
cat <<TEXT
Diese Sitzung offen lassen und in einem zweiten Fenster testen: ssh $ADMIN_USER@<server>
Klappt das nicht: sudo rm /etc/ssh/sshd_config.d/00-malerhub.conf && sudo systemctl restart ssh
                  sudo nft delete table inet malerhub
Danach prüfen: sudo infra/server/check.sh
TEXT
[ ! -e /var/run/reboot-required ] || echo "Ein Neustart ist nötig (neuer Kernel): sudo reboot"
