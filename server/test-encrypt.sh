#!/usr/bin/env bash
# Prüft setup-host.sh und encrypt.sh in einer virtuellen Maschine: einrichten, verschlüsseln, Start mit und ohne Tang-Server, Notfall-Passwort,
# neue Startumgebung und ob auf der Platte noch Klartext steht.
#   server/test-encrypt.sh <ubuntu-version> [bios|uefi] [dhcp|dhcp32|static|onlink] [boot|noboot]
# onlink: einzelne Adresse (/32) mit Gateway außerhalb, wie bei manchen Hostern.
# dhcp32: dasselbe per DHCP und Platte als sda, wie bei OVH VPS. Legt eine Netzwerkkarte an, braucht sudo und dnsmasq.
# noboot: /boot liegt wie bei manchen Hostern auf der Systemplatte und bekommt erst dabei eine eigene Partition.
# Braucht qemu-system-x86, qemu-utils, cloud-image-utils, ovmf, tang, jose, socat und am besten /dev/kvm (ohne
# dauert es etwa zehnmal so lang). VM_IMAGE=<datei> nutzt ein vorhandenes Image, WORK=<ordner> bleibt danach stehen.
set -euo pipefail
cd "$(dirname "$0")"
release="${1:?Ubuntu-Version fehlt}" firmware="${2:-bios}" network="${3:-dhcp}" layout="${4:-boot}"
work="${WORK:-$(mktemp -d)}"
mkdir -p "$work"
port=$((20000 + RANDOM % 10000)) tang_port=$((30000 + RANDOM % 10000))
vm_pid="" tang_pid=""
finish() {
  [ -z "$vm_pid" ] || kill "$vm_pid" 2>/dev/null || true
  [ -z "$tang_pid" ] || kill "$tang_pid" 2>/dev/null || true
  if [ "$network" = dhcp32 ]; then
    [ ! -e "$work/dnsmasq.pid" ] || sudo kill "$(cat "$work/dnsmasq.pid")" || true
    sudo ip link del mhtest 2>/dev/null || true
  fi
  [ -n "${WORK:-}" ] || rm -rf "$work"
}
trap finish EXIT
step() { printf '\n### [%4ss] %s\n' "$SECONDS" "$*"; }
ok() { echo "ok: $*"; }
die() { echo "FEHLGESCHLAGEN: $*" >&2; tail -n 60 "$work/console.log" >&2 || true; sudo tail -n 40 "$work/dnsmasq.log" >&2 2>/dev/null || true; exit 1; }
if [ -w /dev/kvm ]; then accel=(-enable-kvm -cpu host) slow=1; else accel=(-accel "tcg,thread=multi" -cpu max) slow=10; fi

image="${VM_IMAGE:-$work/base.img}"
if [ ! -e "$image" ]; then
  url="https://cloud-images.ubuntu.com/releases/$release/release" file="ubuntu-$release-server-cloudimg-amd64.img"
  curl -fsSL -o "$image" "$url/$file"
  sum="$(curl -fsSL "$url/SHA256SUMS" | awk -v f="*$file" '$2 == f { print $1 }')"
  sha256sum --quiet -c <<<"$sum  $image"
fi

# --- Tang auf diesem Rechner, für die VM unter 10.0.2.2 ---
tangd="$(find /usr/libexec /usr/lib -name tangd -type f | head -1)"
keygen="$(find /usr/libexec /usr/lib -name tangd-keygen -type f | head -1)"
new_tang_keys() { # setzt $thumbprint
  local key
  rm -rf "$work/tang"
  mkdir "$work/tang"
  "$keygen" "$work/tang"
  for key in "$work"/tang/*.jwk; do
    if jose jwk use -i "$key" -r -u verify -o /dev/null 2>/dev/null; then thumbprint="$(jose jwk thp -a S256 -i "$key")"; fi
  done
}
start_tang() { socat "TCP-LISTEN:$tang_port,fork,reuseaddr" "EXEC:$tangd $work/tang" 2>/dev/null & tang_pid=$!; }
stop_tang() { kill "$tang_pid"; wait "$tang_pid" 2>/dev/null || true; tang_pid=""; }
new_tang_keys
start_tang

# --- VM ---
ssh-keygen -q -t ed25519 -N "" -f "$work/key"
{
  printf '#cloud-config\npackage_update: false\nssh_authorized_keys: ["%s"]\n' "$(cat "$work/key.pub")"
  if [ -n "${HTTPS_PROXY:-}" ]; then # hinter einem lokalen Proxy: auch die VM
    printf 'ca_certs:\n  trusted:\n    - |\n'
    sed 's/^/      /' "${SSL_CERT_FILE:?}"
    printf 'bootcmd:\n  - "echo %s > /etc/apt/apt.conf.d/99proxy"\n' "'Acquire::https::Proxy \\\"${HTTPS_PROXY/127.0.0.1/10.0.2.2}\\\";'"
    printf 'runcmd:\n  - sed -i s,http://,https://,g /etc/apt/sources.list /etc/apt/sources.list.d/ubuntu.sources || true\n'
  fi
} >"$work/user"
echo "instance-id: test" >"$work/meta"
if [ "$network" = static ]; then
  setting='addresses: [10.0.2.15/24], routes: [{ to: 0.0.0.0/0, via: 10.0.2.2 }], nameservers: { addresses: [10.0.2.3] }'
elif [ "$network" = onlink ]; then
  setting='addresses: [10.0.2.15/32], routes: [{ to: 0.0.0.0/0, via: 10.0.2.2, on-link: true }], nameservers: { addresses: [10.0.2.3] }'
else
  setting='dhcp4: true'
fi
printf 'version: 2\nethernets:\n  wan: { match: { macaddress: "52:54:00:00:01:02" }, %s }\n' "$setting" >"$work/net"
cloud-localds --network-config="$work/net" "$work/seed.img" "$work/user" "$work/meta"
qemu-img create -q -f qcow2 -b "$(realpath "$image")" -F qcow2 "$work/disk.qcow2" 14G
bios=()
if [ "$firmware" = uefi ]; then
  cp /usr/share/OVMF/OVMF_VARS_4M.fd "$work/vars.fd"
  bios=(-drive "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd" -drive "if=pflash,format=raw,file=$work/vars.fd")
fi
drive=(-drive "file=$work/disk.qcow2,if=virtio,cache=unsafe,discard=unmap")
netdev="user,id=wan,hostfwd=tcp:127.0.0.1:$port-:22" address=127.0.0.1
if [ "$network" = dhcp32 ]; then
  sudo ip tuntap add mhtest mode tap user "$(id -un)"
  sudo ip addr add 10.0.2.2/24 dev mhtest
  sudo ip link set mhtest up
  sudo sysctl -qw net.ipv4.ip_forward=1
  sudo iptables -t nat -A POSTROUTING -s 10.0.2.0/24 ! -o mhtest -j MASQUERADE
  sudo iptables -I FORWARD -i mhtest -j ACCEPT
  sudo iptables -I FORWARD -o mhtest -j ACCEPT
  # Adresse fest an der Netzwerkkarte, wie beim Hoster: Die Startumgebung meldet sich mit einer anderen Kennung als das
  # System, ohne feste Zuordnung wäre die einzige Adresse dann vergeben.
  sudo dnsmasq --conf-file=/dev/null --interface=mhtest --bind-interfaces --pid-file="$work/dnsmasq.pid" --dhcp-leasefile="$work/leases" \
    --user=root --dhcp-range=10.0.2.15,10.0.2.15 --dhcp-host=52:54:00:00:01:02,10.0.2.15 \
    --log-dhcp --log-facility="$work/dnsmasq.log" --dhcp-option-force=1,255.255.255.255 --dhcp-option-force=3,10.0.2.2 --dhcp-option-force=6,10.0.2.2
  drive=(-device virtio-scsi-pci -drive "file=$work/disk.qcow2,if=none,id=system,cache=unsafe,discard=unmap" -device "scsi-hd,drive=system")
  netdev="tap,id=wan,ifname=mhtest,script=no,downscript=no" address=10.0.2.15 port=22
fi
start_vm() {
  qemu-system-x86_64 -machine q35 "${accel[@]}" -smp 2 -m 3072 -display none ${bios[@]+"${bios[@]}"} \
    -serial "file:$work/console.log" -monitor "unix:$work/monitor,server=on,wait=off" \
    "${drive[@]}" -drive "file=$work/seed.img,if=virtio,format=raw,readonly=on" \
    -netdev "$netdev" -device "virtio-net-pci,netdev=wan,mac=52:54:00:00:01:02" &
  vm_pid=$!
}
vm() {
  # shellcheck disable=SC2029 # soll hier aufgelöst werden
  ssh -q -i "$work/key" -p "$port" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 \
    -o ServerAliveInterval=15 "ubuntu@$address" "sudo bash -c $(printf '%q' "$*")"
}
wait_for() { # wait_for <sekunden> <befehl…>
  local until=$((SECONDS + $1 * slow)); shift
  until "$@" >/dev/null 2>&1; do [ "$SECONDS" -lt "$until" ] || return 1; sleep 3; done
}
boot_id() { vm "cat /proc/sys/kernel/random/boot_id"; }
# shellcheck disable=SC2329 # Aufruf über wait_for
rebooted() { local now; now="$(boot_id)" && [ -n "$now" ] && [ "$now" != "$before" ]; }
monitor() { socat - "UNIX-CONNECT:$work/monitor" >/dev/null; }
type_keys() { { grep -o . <<<"$1" | sed 's/^/sendkey /'; echo "sendkey ret"; } | while read -r line; do echo "$line"; sleep 0.3; done | monitor; }
# Tippt wie an der Web-Konsole des Hosters, immer wieder, bis das System startet.
type_passphrase() {
  local try
  # Mehr Fehlversuche als die üblichen drei dürfen nicht aussperren.
  for try in 1 2 3 4 5; do type_keys falsch; sleep $((4 * slow)); done
  for try in 1 2 3 4 5 6; do
    monitor <<<"screendump $work/prompt-$try.ppm"
    type_keys "$(passphrase)"
    if wait_for 30 rebooted; then return 0; fi
  done
  return 1
}

step "Ubuntu $release, $firmware, $network: starten"
start_vm
wait_for 120 vm "cloud-init status --wait || true" || die "VM startet nicht"
vm "echo VORHER-klartext-marke >/root/before; dd if=/dev/urandom of=/root/big bs=1M count=100 status=none; sha256sum /root/big >/root/sum; sync"

if [ "$network" = dhcp32 ]; then
  vm "ip -4 -o addr show scope global | grep -q '10.0.2.15/32' && ip route show default | grep -q 'proto dhcp' && [ -e /dev/sda1 ]" || die "stellt OVH nicht nach"
fi
if [ "$layout" = noboot ]; then
  step "/boot auf die Systemplatte legen"
  before="$(boot_id)"
  vm "umount /boot/efi && cp -ax /boot /root/boot && umount /boot && cp -a /root/boot/. /boot/ && rm -r /root/boot && sed -i '/[[:space:]]\/boot[[:space:]]/d' /etc/fstab &&
    systemctl daemon-reload && mount -a && if [ -d /sys/firmware/efi ]; then grub-install --target=x86_64-efi --no-nvram; else grub-install --target=i386-pc /dev/vda; fi && update-grub" >"$work/noboot" 2>&1 || { cat "$work/noboot"; die "Umbau"; }
  vm "systemctl reboot" || true
  wait_for 120 rebooted || die "startet nach dem Umbau nicht"
  if vm "mountpoint -q /boot"; then die "/boot ist noch eine eigene Partition"; fi
fi

step "Grundeinrichtung"
tar -C .. -cz server | vm "mkdir -p /opt/malerhub && tar -xz -C /opt/malerhub && chown -R root: /opt/malerhub"
if vm "mv /home/ubuntu/.ssh/authorized_keys /tmp/keys; /opt/malerhub/server/setup-host.sh; rc=\$?; mv /tmp/keys /home/ubuntu/.ssh/authorized_keys; exit \$rc" >"$work/setup" 2>&1; then die "läuft ohne SSH-Schlüssel"; fi
grep -q "kein SSH-Schlüssel" "$work/setup" || { cat "$work/setup"; die "falscher Grund"; }
for _ in 1 2; do # zweimal: muss sich wiederholen lassen
  vm "/opt/malerhub/server/setup-host.sh" >"$work/setup" 2>&1 || { tail -n 40 "$work/setup"; die "setup-host.sh"; }
done
hardened() {
  vm "systemctl is-active -q nftables fail2ban docker cron && nft list table inet malerhub | grep -q 'policy drop' &&
    [ \"\$(sshd -T | grep -c '^passwordauthentication no')\" = 1 ] && [ \"\$(swapon --show --noheadings | wc -l)\" = 1 ] &&
    [ \"\$(grep -c swapfile /etc/fstab)\" = 1 ] && command -v malerhub" >/dev/null
}
hardened || die "Grundeinrichtung unvollständig"
ok "Eingerichtet, ohne SSH-Schlüssel abgelehnt"

step "Verschlüsseln"
vm "cat >/root/encrypt.sh; chmod +x /root/encrypt.sh" <encrypt.sh
if printf 'http://10.0.2.2:%s\n%s\n' "$tang_port" "$(printf 'A%.0s' {1..43})" | vm /root/encrypt.sh >"$work/out" 2>&1; then die "fremder Schlüssel wird angenommen"; fi
grep -q "anderen Schlüssel" "$work/out" || { cat "$work/out"; die "falscher Grund"; }
ok "Fremder Tang-Schlüssel wird abgelehnt"
before="$(boot_id)"
: >"$work/out"
passphrase() { sed -n 's/^Notfall-Passwort: //p' "$work/out"; }
{
  printf 'http://10.0.2.2:%s\n%s\n' "$tang_port" "$thumbprint"
  for _ in $(seq $((120 * slow))); do [ -z "$(passphrase)" ] || break; sleep 1; done
  passphrase
} | vm /root/encrypt.sh >"$work/out" 2>&1 || true
[ -n "$(passphrase)" ] || { cat "$work/out"; die "kein Notfall-Passwort"; }
wait_for 240 rebooted || die "Das verschlüsselte System startet nicht"
[ "$(vm "findmnt -no SOURCE /")" = /dev/mapper/root ] || die "/ ist nicht verschlüsselt"
vm "sha256sum -c --status /root/sum" || die "Daten beschädigt"
vm "mountpoint -q /boot && ! systemctl --failed --no-legend | grep ." || die "System nicht in Ordnung"
vm "swapon --show --noheadings; lsblk -o NAME,FSTYPE,SIZE,MOUNTPOINTS"
if grep -aqF "$(passphrase)" "$work/console.log"; then die "Notfall-Passwort steht auf der Konsole"; fi
if vm "journalctl -o cat; cat /var/log/*.log" | grep -acF "$(passphrase)" >/dev/null; then die "Notfall-Passwort steht im Protokoll"; fi
hardened || die "Grundeinrichtung nach dem Verschlüsseln unvollständig"
ok "Verschlüsselt, startet mit dem Tang-Server ohne Eingriff"

step "Neue Startumgebung, wie nach einem Kernel-Update"
vm "echo NACHHER-klartext-marke >/root/after; if [ -e /usr/bin/dracut ]; then dracut --force --regenerate-all; else update-initramfs -u -k all; fi; update-grub" >/dev/null 2>&1
before="$(boot_id)"
vm "systemctl reboot" || true
wait_for 120 rebooted || die "startet mit neuer Startumgebung nicht"
ok "Startet auch danach"

step "Ohne Tang-Server"
before="$(boot_id)"
stop_tang
vm "systemctl reboot" || true
sleep 240 # länger als jede Wartezeit der Startumgebung
if rebooted; then die "startet ohne Tang-Server"; fi
start_tang
wait_for 90 rebooted || die "startet nicht, wenn der Tang-Server wiederkommt"
ok "Wartet und startet von selbst, sobald der Tang-Server wieder da ist"
before="$(boot_id)"
stop_tang
vm "systemctl reboot" || true
sleep $((25 + 5 * slow))
type_passphrase || die "Notfall-Passwort öffnet nicht"
ok "Notfall-Passwort an der Konsole, auch nach fünf Fehlversuchen"

step "Umzug auf einen anderen Tang-Server"
if vm "/root/encrypt.sh check"; then die "Prüfung gelingt ohne Tang-Server"; fi
start_tang
vm "/root/encrypt.sh check" || die "Prüfung scheitert trotz Tang-Server"
secret="$(passphrase)"
new_tang_keys
if vm "/root/encrypt.sh check"; then die "Prüfung gelingt mit fremdem Schlüssel"; fi
if printf 'http://10.0.2.2:%s\n%s\nfalsch\n' "$tang_port" "$thumbprint" | vm /root/encrypt.sh >"$work/move" 2>&1; then die "falsches Passwort wird angenommen"; fi
printf 'http://10.0.2.2:%s\n%s\n%s\n' "$tang_port" "$thumbprint" "$secret" | vm /root/encrypt.sh >"$work/move" 2>&1 || { cat "$work/move"; die "Umzug"; }
vm "/root/encrypt.sh check" || die "Prüfung scheitert nach dem Umzug"
[ "$(vm "clevis luks list -d \$(blkid -t TYPE=crypto_LUKS -o device)" | wc -l)" = 1 ] || die "alter Tang-Server ist noch eingetragen"
before="$(boot_id)"
vm "systemctl reboot" || true
wait_for 120 rebooted || die "startet nach dem Umzug nicht"
ok "Neuer Tang-Server, alter ausgetragen"

step "Kopie der Platte"
vm "echo GEGENPROBE-klartext-marke >/boot/marker; sync; systemctl poweroff" || true
wait "$vm_pid" || true
vm_pid=""
qemu-img convert -O raw "$work/disk.qcow2" "$work/disk.raw"
found="$(LC_ALL=C grep -aoE '(VORHER|NACHHER|GEGENPROBE)-klartext-marke' "$work/disk.raw" | sort -u | paste -sd' ')"
[ "$found" = GEGENPROBE-klartext-marke ] || die "Klartext auf der Platte: $found"
ok "Kein Klartext außer in /boot"
step "Alles bestanden"
