#!/usr/bin/env bash
# Test für infra/server/{setup,setup-tang,setup-storage}.sh in zwei virtuellen Maschinen (Ubuntu LTS): Erstlauf,
# zweiter Lauf, Neustart mit und ohne Tang-Server, Notfall-Passwort, Header-Sicherung, Docker-Sperre und ob auf der
# Platte wirklich kein Klartext steht. Container reichen dafür nicht (eigener Kernel, systemd, Neustart).
# Braucht qemu-system-x86, qemu-utils, cloud-image-utils und am besten /dev/kvm (ohne dauert es etwa zehnmal so lang).
#   infra/test/storage-vm.sh [arbeitsordner]
# VM_IMAGE=<datei> nutzt ein vorhandenes Cloud-Image statt des Downloads.
set -euo pipefail
cd "$(dirname "$0")/.."
work="${1:-$(mktemp -d)}"
mkdir -p "$work"
work="$(cd "$work" && pwd)"
release=26.04
app_ip=10.77.0.2 tang_ip=10.77.0.1 other_ip=10.77.0.9
passphrase="test-$(openssl rand -hex 12)"
marker="KLARTEXT-$(openssl rand -hex 12)"

pids=()
cleanup() { for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done; }
trap cleanup EXIT
step() { printf '\n==> [%4ss] %s\n' "$SECONDS" "$*"; }
ok() { echo "ok      $*"; }
fail() { echo "FEHLER  $*" >&2; tail -n 30 "$work/app.log" >&2 || true; exit 1; }

if [ -w /dev/kvm ]; then accel=(-enable-kvm -cpu host) slow=1; else accel=(-accel "tcg,thread=multi" -cpu max) slow=10; fi

image="${VM_IMAGE:-$work/base.img}"
if [ ! -e "$image" ]; then
  step "Ubuntu $release laden"
  url="https://cloud-images.ubuntu.com/releases/$release/release"
  file="ubuntu-$release-server-cloudimg-amd64.img"
  curl -fsSL -o "$image" "$url/$file"
  sum="$(curl -fsSL "$url/SHA256SUMS" | awk -v f="*$file" '$2 == f { print $1 }')"
  sha256sum --quiet -c <<<"$sum  $image"
fi
image="$(realpath "$image")"

[ -e "$work/key" ] || ssh-keygen -q -t ed25519 -N "" -f "$work/key"
# Läuft der Test hinter einem lokalen HTTPS-Proxy, nutzen ihn auch die VMs (10.0.2.2 = dieser Rechner).
proxy="${HTTPS_PROXY:-}"
proxy="${proxy/127.0.0.1/10.0.2.2}"

create_vm() { # create_vm <name> <ip> <nummer>
  qemu-img create -q -f qcow2 -b "$image" -F qcow2 "$work/$1.qcow2" 16G
  {
    printf '#cloud-config\nhostname: %s\npackage_update: false\nssh_authorized_keys: ["%s"]\n' "$1" "$(cat "$work/key.pub")"
    if [ -n "$proxy" ]; then
      printf 'ca_certs:\n  trusted:\n    - |\n'
      sed 's/^/      /' "${SSL_CERT_FILE:?}"
    fi
  } >"$work/$1-user"
  echo "instance-id: $1" >"$work/$1-meta"
  cat >"$work/$1-net" <<NET
version: 2
ethernets:
  wan: { match: { macaddress: "52:54:00:00:01:0$3" }, dhcp4: true }
  lan: { match: { macaddress: "52:54:00:00:02:0$3" }, addresses: [$2/24] }
NET
  cloud-localds --network-config="$work/$1-net" "$work/$1-seed.img" "$work/$1-user" "$work/$1-meta"
}
start_vm() { # start_vm <name> <nummer> <listen|connect>: direkte Leitung zwischen beiden VMs
  qemu-system-x86_64 "${accel[@]}" -smp 2 -m 2560 -display none -serial "file:$work/$1.log" \
    -drive "file=$work/$1.qcow2,if=virtio,cache=unsafe" -drive "file=$work/$1-seed.img,if=virtio,format=raw,readonly=on" \
    -netdev "user,id=wan,hostfwd=tcp:127.0.0.1:2230$2-:22" -device "virtio-net-pci,netdev=wan,mac=52:54:00:00:01:0$2" \
    -netdev "socket,id=lan,$3=127.0.0.1:22377" -device "virtio-net-pci,netdev=lan,mac=52:54:00:00:02:0$2" &
  pids[$2]=$!
}
vm() { # vm <nummer> <befehl…>: als root in der VM
  local port="2230$1"; shift
  # shellcheck disable=SC2029 # soll hier aufgelöst werden
  ssh -q -i "$work/key" -p "$port" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 \
    -o ServerAliveInterval=15 ubuntu@127.0.0.1 "sudo ${proxy:+https_proxy=$proxy} bash -c $(printf '%q' "$*")"
}
tang() { vm 1 "$@"; }
app() { vm 2 "$@"; }
# warte <sekunden> <befehl…>
warte() {
  local until=$((SECONDS + $1 * slow)); shift
  until "$@" >/dev/null 2>&1; do [ "$SECONDS" -lt "$until" ] || return 1; sleep 3; done
}
boot_id() { app "cat /proc/sys/kernel/random/boot_id"; }
# shellcheck disable=SC2329 # Aufruf über warte
rebooted() { local now; now="$(boot_id)" && [ -n "$now" ] && [ "$now" != "$1" ]; }
reboot_app() { # reboot_app [befehl]
  local before
  before="$(boot_id)"
  app "${1:-systemctl reboot}" || true
  warte 180 rebooted "$before" || fail "App-Server nach dem Neustart nicht per SSH erreichbar"
}
running() { [ "$(app "docker exec probe /busybox cat /data/marker")" = "$marker" ]; }
locked() { app "test ! -e /dev/mapper/storage && ! systemctl is-active -q docker && ! systemctl is-active -q containerd"; }

step "VMs starten"
create_vm tang "$tang_ip" 1
create_vm app "$app_ip" 2
start_vm tang 1 listen
sleep 2
start_vm app 2 connect
for n in 1 2; do warte 180 vm "$n" "cloud-init status --wait" || fail "VM $n startet nicht"; done

step "setup.sh auf beiden Servern"
for n in 1 2; do
  tar -C . -cz server systemd | vm "$n" "mkdir -p /root/infra && tar -xz -C /root/infra && chown -R root: /root/infra"
done
pick() { vm "$1" "ADMIN_USER=ubuntu SWAP_GB=1 /root/infra/server/setup.sh" >"$work/setup-$1.txt" 2>&1; }
pick 1 & first=$!
pick 2 || { tail -n 30 "$work/setup-2.txt"; fail "setup.sh (App-Server)"; }
wait "$first" || { tail -n 30 "$work/setup-1.txt"; fail "setup.sh (Tang-Server)"; }

step "Tang: nur für den App-Server erreichbar"
for port in 22 80 443 0443 70000; do
  if tang "TANG_PORT=$port APP_SERVER_ADDR=$app_ip /root/infra/server/setup-tang.sh" >/dev/null 2>&1; then fail "Tang-Port $port wird angenommen"; fi
done
tang "test ! -e /etc/nftables.d/tang.nft && test ! -e /etc/systemd/system/tangd.socket.d" || fail "abgelehnter Tang-Port hat etwas geändert"
tang "APP_SERVER_ADDR=$app_ip /root/infra/server/setup-tang.sh" >"$work/tang.txt" 2>&1 || { cat "$work/tang.txt"; fail "setup-tang.sh"; }
thumbprint="$(sed -n 's/^ *TANG_THUMBPRINT=//p' "$work/tang.txt")"
app "curl -sf -m 10 -o /dev/null http://$tang_ip:7500/adv" || fail "App-Server erreicht Tang nicht"
app "ip addr add $other_ip/24 dev \$(ip -o -4 addr | awk '/ $app_ip\//{ print \$2 }')"
if app "curl -sf -m 5 -o /dev/null --interface $other_ip http://$tang_ip:7500/adv"; then fail "fremde Adresse erreicht Tang"; fi
tang "systemctl restart nftables && /root/infra/server/setup-tang.sh" >/dev/null 2>&1 && fail "setup-tang.sh ohne Adresse läuft durch"
app "curl -sf -m 10 -o /dev/null http://$tang_ip:7500/adv" || fail "Freigabe übersteht den Neustart der Firewall nicht"
ok "Tang antwortet nur dem App-Server"

storage="TANG_URL=http://$tang_ip:7500 TANG_THUMBPRINT=$thumbprint STORAGE_GB=5 SWAP_GB=1 /root/infra/server/setup-storage.sh"

abgelehnt() { # abgelehnt <grund> <vorher> <nachher>: setup-storage.sh muss mit diesem Grund abbrechen
  app "$2"
  if app "$storage" </dev/null >"$work/abgelehnt.txt" 2>&1; then fail "setup-storage.sh läuft trotz: $1"; fi
  app "$3"
  grep -q "^ABBRUCH: .*$1" "$work/abgelehnt.txt" || { cat "$work/abgelehnt.txt"; fail "falscher Abbruchgrund, erwartet: $1"; }
}

step "Fremde Einhängepunkte werden abgelehnt"
abgelehnt "etwas anderes als der verschlüsselte" "mount -t tmpfs fremd /var/lib/docker" "umount /var/lib/docker"
abgelehnt "unter /opt ist schon etwas" "mkdir -p /opt/fremd && mount -t tmpfs fremd /opt/fremd" "umount /opt/fremd; rmdir /opt/fremd"
abgelehnt "eigenen Eintrag für /var/lib/docker" "echo '/dev/fremd /var/lib/docker ext4 noauto 0 0' >>/etc/fstab" "sed -i '/^.dev.fremd /d' /etc/fstab"
app "test ! -e /var/lib/luks" || fail "abgelehnter Lauf hat etwas angelegt"
ok "keine Daten auf fremden Einhängepunkten"

step "Erstlauf"
app "${storage/$thumbprint/$(printf 'A%.0s' {1..43})}" >/dev/null 2>&1 && fail "fremder Tang-Schlüssel wird angenommen"
app "test ! -e /var/lib/luks" || fail "abgelehnter Lauf hat etwas angelegt"
printf '%s\n%s\n' "$passphrase" "$passphrase" | app "$storage" >"$work/storage-1.txt" 2>&1 || { tail -n 40 "$work/storage-1.txt"; fail "setup-storage.sh"; }
if grep -q "$passphrase" "$work"/*.txt; then fail "Notfall-Passwort steht in der Ausgabe"; fi
if app "journalctl -o cat; cat /var/log/*.log" 2>/dev/null | grep -qF "$passphrase"; then fail "Notfall-Passwort steht im Protokoll"; fi
app "/root/infra/server/setup-malerhub.sh" >/dev/null || fail "setup-malerhub.sh"
app "sudo -iu malerhub test -w /home/malerhub -a -e /home/malerhub/.profile" || fail "Home von malerhub unvollständig"
# Deployment als Dienst: läuft als malerhub, zeigt das Protokoll, meldet Fehler, der Neustart wartet darauf.
app "cp /root/infra/systemd/malerhub-release@.service /etc/systemd/system/ && systemctl daemon-reload && install -d /opt/malerhub/infra/scripts"
printf '#!/bin/sh\nid -un\nsleep 2\n[ ! -e /run/release-rot ] || { echo rot >&2; exit 1; }\necho fertig\n' |
  app "cat >/opt/malerhub/infra/scripts/release.sh; chmod +x /opt/malerhub/infra/scripts/release.sh"
[ "$(app malerhub-release | paste -sd' ')" = "malerhub fertig" ] || fail "malerhub-release"
if app "touch /run/release-rot; malerhub-release" >"$work/release.txt" 2>&1; then fail "gescheitertes Deployment gilt als Erfolg"; fi
grep -qx rot "$work/release.txt" || fail "Fehler des Deployments wird nicht angezeigt"
if app "malerhub-release ../etc" >/dev/null 2>&1; then fail "ungültige Instanz wird angenommen"; fi
app "journalctl -o cat | grep -qx rot" && fail "Ausgabe des Deployments steht im unverschlüsselten Journal"
app "systemctl show -p After --value storage-reboot | grep -qw malerhub-release@malerhub.service" || fail "Neustart wartet nicht auf das Deployment"
# Der Marker kommt über stdin: Befehlszeilen von sudo stehen in /var/log, also außerhalb des Speichers.
echo "$marker" | app "cat >/run/marker"
# Ein Container mit Volume und Neustart-Regel wie in Produktion, ohne Image aus dem Internet. Er gibt den Marker
# bei jedem Start aus, damit er auch im Container-Log steht.
app "apt-get install -y -q busybox-static >/dev/null && tar -c -C /bin busybox | docker import - probe >/dev/null &&
  docker run -d --name probe --restart unless-stopped -v probe:/data probe /busybox sh -c '/busybox cat /data/marker; trap exit TERM; while :; do /busybox sleep 1; done' >/dev/null &&
  docker exec -i probe /busybox sh -c '/busybox cat >/data/marker' </run/marker &&
  for d in /opt/malerhub /etc/malerhub /var/lib/malerhub /home/malerhub; do cp /run/marker \$d/marker; done" >/dev/null || fail "Testdaten"
checked() { # Einschränkung der Test-VM: Backup-Timer und Alarm gehören zum Deployment, nicht zu diesem Test.
  app "/root/infra/server/check.sh" >"$work/check.txt" 2>&1 || true
  if grep '^FEHLER' "$work/check.txt" | grep -vE 'Alarm bei voller Platte'; then fail "check.sh: $1"; fi
}
checked "nach dem Erstlauf"
grep -E 'erschlüsselt|Tang|Notfall|Speicher|Docker|Auslagerung' "$work/check.txt"

step "Zweiter Lauf ohne Angaben ändert nichts"
before="$(app "cat /etc/fstab; cryptsetup luksDump /var/lib/luks/storage.img" | sha256sum)"
app "SWAP_GB=1 /root/infra/server/setup-storage.sh" >"$work/storage-2.txt" 2>&1 || { tail -n 40 "$work/storage-2.txt"; fail "zweiter Lauf"; }
app "SWAP_GB=1 ADMIN_USER=ubuntu /root/infra/server/setup.sh" >"$work/setup-3.txt" 2>&1 || { tail -n 40 "$work/setup-3.txt"; fail "setup.sh nach setup-storage.sh"; }
[ "$before" = "$(app "cat /etc/fstab; cryptsetup luksDump /var/lib/luks/storage.img" | sha256sum)" ] || fail "zweiter Lauf ändert fstab oder LUKS-Header"
running || fail "Container läuft nach dem zweiten Lauf nicht"
app "test ! -e /swapfile" || fail "unverschlüsselte Auslagerungsdatei ist wieder da"
ok "idempotent"
abgelehnt "etwas anderes als der verschlüsselte" "mount -t tmpfs fremd /var/lib/malerhub" \
  "/root/infra/server/check.sh >/run/check.txt; umount /var/lib/malerhub; grep -q '^FEHLER  Verschlüsselt: /var/lib/malerhub' /run/check.txt"
ok "fremder Einhängepunkt fällt auch später auf"

step "Neustart mit Tang-Server"
reboot_app
warte 120 running || { app "systemctl --no-pager status storage-unlock docker; systemctl list-jobs" || true; fail "Container kommt nicht von selbst hoch"; }
if app "journalctl -b -k -o cat | grep -E 'EXT4-fs \(dm-.*recovery'"; then fail "Speicher wurde beim Herunterfahren nicht sauber ausgehängt"; fi
checked "nach dem Neustart"
ok "startet ohne Eingriff"

step "Neustart ohne Tang-Server"
tang "systemctl stop tangd.socket"
reboot_app
sleep $((20 * slow))
locked || fail "Docker läuft, obwohl der Speicher gesperrt ist"
app "test -z \"\$(ls -A /var/lib/docker /var/lib/containerd /opt | grep -v ':\$')\"" || fail "Daten auf der unverschlüsselten Platte"
if app "touch /var/lib/docker/x 2>/dev/null"; then fail "unverschlüsselter Ordner ist beschreibbar"; fi
app "timeout 60 /root/infra/server/check.sh" >"$work/check.txt" 2>&1 && fail "check.sh meldet den gesperrten Speicher nicht"
grep -q '^FEHLER  Speicher ist gesperrt' "$work/check.txt" || fail "check.sh nennt den gesperrten Speicher nicht"
ok "SSH geht, Docker wartet, nichts wird unverschlüsselt angelegt"
tang "systemctl start tangd.socket"
warte 90 running || fail "kommt nach Rückkehr des Tang-Servers nicht von selbst hoch"
ok "startet von selbst, sobald der Tang-Server wieder da ist"

step "Automatischer Neustart nur mit Tang-Server"
# setup.sh lief oben noch einmal nach setup-storage.sh und darf den eigenen Neustart nicht wieder einschalten.
app "apt-config dump Unattended-Upgrade::Automatic-Reboot | grep -q false" || fail "unattended-upgrades startet selbst neu"
before="$(boot_id)"
app "rm -f /run/reboot-required; systemctl start storage-reboot" || fail "Prüfung der Freigabe scheitert trotz Tang-Server"
tang "systemctl stop tangd.socket"
if app "touch /run/reboot-required; systemctl start storage-reboot" 2>/dev/null; then fail "fehlende Freigabe wird nicht gemeldet"; fi
sleep $((5 * slow))
[ "$(boot_id)" = "$before" ] || fail "Neustart ohne Bedarf oder ohne Freigabe"
app "systemctl reset-failed"
tang "systemctl start tangd.socket"
reboot_app "systemctl start storage-reboot"
warte 120 running || fail "Container kommt nach dem automatischen Neustart nicht hoch"
tang "systemctl stop tangd.socket"
ok "startet nur bei Bedarf und mit Freigabe neu"

step "Notfall-Passwort und Header-Sicherung"
reboot_app
locked || fail "Speicher ist nicht gesperrt"
if echo "falsches-passwort-123456" | app "storage-unlock --passphrase" >/dev/null 2>&1; then fail "falsches Passwort wird angenommen"; fi
app "dd if=/dev/zero of=/var/lib/luks/storage.img bs=1M count=16 conv=notrunc status=none"
if echo "$passphrase" | app "storage-unlock --passphrase" >/dev/null 2>&1; then fail "entsperrt trotz zerstörtem Header"; fi
app "cryptsetup luksHeaderRestore -q /var/lib/luks/storage.img --header-backup-file /home/ubuntu/luks-header-backup.img" || fail "Header lässt sich nicht zurückspielen"
echo "$passphrase" | app "storage-unlock --passphrase" >/dev/null || fail "Notfall-Passwort entsperrt nicht"
warte 90 running || fail "App startet nach dem Entsperren von Hand nicht"
ok "Entsperren von Hand, auch nach zerstörtem Header"

step "Neuer Tang-Schlüssel (Monitoring-Server ersetzt)"
tang "systemctl start tangd.socket; rm -f /var/lib/tang/*.jwk; APP_SERVER_ADDR=$app_ip /root/infra/server/setup-tang.sh" >"$work/tang.txt" 2>&1 || { cat "$work/tang.txt"; fail "neue Tang-Schlüssel"; }
thumbprint="$(sed -n 's/^ *TANG_THUMBPRINT=//p' "$work/tang.txt")"
if app "storage-unlock --check" 2>/dev/null; then fail "alter Schlüssel gilt noch"; fi
echo "$passphrase" | app "TANG_THUMBPRINT=$thumbprint SWAP_GB=1 /root/infra/server/setup-storage.sh" >"$work/storage-3.txt" 2>&1 || { tail -n 40 "$work/storage-3.txt"; fail "neu binden"; }
app "storage-unlock --check && test \$(clevis luks list -d /var/lib/luks/storage.img | wc -l) = 1" >/dev/null || fail "Bindung an den neuen Schlüssel"
checked "nach dem Schlüsselwechsel"
ok "Wechsel des Tang-Schlüssels"

step "Kopie der Platte enthält keinen Klartext"
# Gegenprobe außerhalb des Speichers, damit die Suche nachweislich etwas findet.
echo "GEGENPROBE-$marker" | app "cat >/var/tmp/marker; sync; systemctl poweroff" || true
wait "${pids[2]}" 2>/dev/null || true
found="$(LC_ALL=C grep -aoE "[[:print:]]{0,100}$marker" "$work/app.qcow2" | sort -u || true)"
[ "$found" = "GEGENPROBE-$marker" ] || { echo "Gefunden: ${found:-nichts, auch die Gegenprobe nicht}"; fail "Klartext auf der Platte"; }
ok "keine App-Daten im Abbild"
step "Alles bestanden"
