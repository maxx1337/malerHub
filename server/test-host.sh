#!/usr/bin/env bash
# Prüft die Einstellungen aus cloud-init.yaml in einem Ubuntu-Container: SSH, fail2ban, Protokolle, Firewall.
#   server/test-host.sh       (TEST_IMAGE: anderes Image, z. B. mit schon installierten Paketen)
# Die Firewall wird mit echten Verbindungen zwischen drei Netzwerk-Namensräumen geprüft: außen, Server, Container.
set -euo pipefail
if [ "${1:-}" != inside ]; then
  cd "$(dirname "$0")"
  exec docker run --rm --privileged -v "$PWD:/server:ro" "${TEST_IMAGE:-ubuntu:24.04}" bash /server/test-host.sh inside
fi

die() { echo "FEHLGESCHLAGEN: $*" >&2; exit 1; }
ok() { echo "ok: $*"; }
if ! command -v fail2ban-client >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q >/dev/null
  apt-get install -y -q cloud-init cron fail2ban iproute2 iptables logrotate nftables openssh-server python3-systemd python3-yaml rsyslog unattended-upgrades >/dev/null 2>&1
fi
cloud-init schema --config-file /server/cloud-init.yaml || die "cloud-init.yaml ist ungültig"
python3 - <<'PY'
import os, yaml
config = yaml.safe_load(open("/server/cloud-init.yaml"))
for f in config["write_files"]:
    os.makedirs(os.path.dirname(f["path"]), exist_ok=True)
    open(f["path"], "w").write(f["content"])
open("/tmp/logrotate.sh", "w").write(next(c for c in config["runcmd"] if "/etc/logrotate.d/" in c))
PY

mkdir -p /run/sshd
sshd -t || die "sshd lehnt die Konfiguration ab"
ssh="$(sshd -T -C user=root,host=x,addr=192.0.2.1)"
for want in "passwordauthentication no" "kbdinteractiveauthentication no" "permitrootlogin (without|prohibit)-password"; do
  grep -qxE "$want" <<<"$ssh" || die "SSH: $want fehlt"
done
ok "SSH nur mit Schlüssel"
fail2ban-client -t >/dev/null 2>&1 || die "fail2ban lehnt die Konfiguration ab"
grep -q "'sshd', 'addaction', 'nftables" <<<"$(fail2ban-client -d 2>/dev/null)" || die "fail2ban sperrt nicht über nftables"
ok "fail2ban überwacht SSH"
sh /tmp/logrotate.sh
for file in rsyslog fail2ban wtmp btmp; do
  if ! grep -qE '^\s*daily$' "/etc/logrotate.d/$file" || ! grep -qE '^\s*rotate 13$' "/etc/logrotate.d/$file"; then die "/etc/logrotate.d/$file: nicht 14 Tage"; fi
done
ok "Protokolle 14 Tage"
grep -q 'Unattended-Upgrade "1"' /etc/apt/apt.conf.d/20auto-upgrades || die "automatische Updates sind aus"
systemd-analyze calendar "*-*-* 21:00" >/dev/null
grep -q 'Automatic-Reboot "false"' <<<"$(apt-config dump Unattended-Upgrade::Automatic-Reboot)" || die "Neustart ohne Prüfung des Tang-Servers"
grep -q '^0 22 .* malerhub reboot-if-needed' <(sed 's#/usr/local/bin/##' /etc/cron.d/malerhub) || die "täglicher Neustart bei Bedarf fehlt"
ok "Automatische Sicherheitsupdates"

# --- Firewall ---
ipv6=""
if [ -e /proc/net/if_inet6 ]; then
  ipv6=1
  echo 0 | tee /proc/sys/net/ipv6/conf/{all,default}/disable_ipv6 >/dev/null
fi
ip netns add outside
ip netns add container
ip link add wan type veth peer name eth0 netns outside
ip link add br-test type bridge
ip link add port type veth peer name eth0 netns container
ip link set port master br-test
for dev in lo wan br-test port; do ip link set "$dev" up; done
ip addr add 192.0.2.1/24 dev wan
ip addr add 172.30.0.1/24 dev br-test
for ns in outside container; do ip -n $ns link set lo up; ip -n $ns link set eth0 up; done
ip -n outside addr add 192.0.2.2/24 dev eth0
if [ -n "$ipv6" ]; then
  ip netns exec outside sh -c 'echo 0 >/proc/sys/net/ipv6/conf/all/disable_ipv6'
  ip -6 addr add 2001:db8:1::1/64 dev wan nodad
  ip -n outside -6 addr add 2001:db8:1::2/64 dev eth0 nodad
fi
ip -n container addr add 172.30.0.2/24 dev eth0
ip -n outside route add default via 192.0.2.1; ip -n container route add default via 172.30.0.1
echo 1 >/proc/sys/net/ipv4/ip_forward

listen() { # listen <befehl davor …> -- <ports>
  local prefix=(); while [ "$1" != -- ]; do prefix+=("$1"); shift; done; shift
  "${prefix[@]}" python3 -c '
import socket, sys, time
v6 = socket.has_dualstack_ipv6()
options = dict(family=socket.AF_INET6, dualstack_ipv6=True) if v6 else {}
s = [socket.create_server(("" if not v6 else "::", int(p)), **options) for p in sys.argv[1:]]
time.sleep(60)' "$@" &
}
listen env -- 22 80 443 5432
listen ip netns exec container -- 3000 5432
listen ip netns exec outside -- 443
sleep 1
reach() { # reach <von> <adresse> <port>
  ip netns exec "$1" timeout 1 bash -c "exec 3<>/dev/tcp/$2/$3" 2>/dev/null
}
open() { reach "$@" || die "$1 erreicht $2 Port $3 nicht"; }
closed() { ! reach "$@" || die "$1 erreicht $2 Port $3, das sollte gesperrt sein"; }

# So veröffentlicht Docker Ports: 443 gewollt, 5432 aus Versehen.
iptables -t nat -A PREROUTING -i wan -d 192.0.2.1 -p tcp --dport 443 -j DNAT --to 172.30.0.2:3000
iptables -t nat -A PREROUTING -i wan -d 192.0.2.1 -p tcp --dport 15432 -j DNAT --to 172.30.0.2:5432
open outside 192.0.2.1 5432
open outside 192.0.2.1 15432
nft -f /etc/nftables.conf
nft -f /etc/nftables.conf # ein zweites Mal, wie bei "systemctl reload"
for port in 22 80 443; do open outside 192.0.2.1 $port; done
closed outside 192.0.2.1 5432
ok "Von außen nur 22, 80 und 443 offen"
if [ -n "$ipv6" ]; then
  for port in 22 80 443; do open outside 2001:db8:1::1 $port; done
  closed outside 2001:db8:1::1 5432
  ok "Ebenso über IPv6"
else
  echo "ACHTUNG: Dieser Rechner hat kein IPv6, die Regeln dafür sind nicht geprüft."
fi
closed outside 192.0.2.1 15432
closed outside 172.30.0.2 5432
ok "Ein versehentlich veröffentlichter Docker-Port ist zu"
open container 192.0.2.2 443
open container 192.0.2.1 443
ok "Container erreichen das Internet und die eigene Adresse"
echo "Alles bestanden"
