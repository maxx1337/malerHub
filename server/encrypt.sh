#!/usr/bin/env bash
# Verschlüsselt das ganze System nachträglich mit LUKS (./malerhub encrypt, docs/server-installation.md). Der Schlüssel
# kommt bei jedem Start vom Tang-Server, ersatzweise das Notfall-Passwort an der Konsole des Hosters.
#
# Zwei Teile in einer Datei:
#   1. Im laufenden System: prüfen, Passwort zeigen, alles Nötige in den Arbeitsspeicher legen, neu starten.
#   2. Beim Herunterfahren: systemd hängt die Platte aus und startet /run/initramfs/shutdown, also diese Datei aus dem
#      Arbeitsspeicher. Sie verschlüsselt die Platte an Ort und Stelle, trägt die Freigabe ein und startet neu.
# Unverschlüsselt bleibt nur /boot (Kernel und Startumgebung). Liegt /boot auf der Systemplatte, bekommt es dabei eine
# eigene Partition.
set -euo pipefail
say() { printf '\n==> %s\n' "$*"; }
fail() { echo "FEHLER: $*" >&2; exit 1; }

# ===== Teil 2: aus dem Arbeitsspeicher, die Platte ist ausgehängt ==============================================
if [ "$0" = /shutdown ]; then
  export PATH=/usr/sbin:/usr/bin DM_DISABLE_UDEV=1
  exec > >(tee /log /dev/tty1) 2>&1 </dev/null
  # shellcheck source=/dev/null
  . /plan
  : "${ROOT:?}" "${DISK:?}" "${PART:?}" "${IP_ARG:?}" "${SPLIT=}"
  encrypted=""
  # Ohne udev fehlen diese Verweise. Die Werkzeuge für Startumgebung und GRUB suchen darüber die Partitionen.
  link_uuid() { mkdir -p /dev/disk/by-uuid; ln -sf "$1" "/dev/disk/by-uuid/$(blkid -p -s UUID -o value "$1")"; }
  restart() { sync; echo b >/proc/sysrq-trigger; sleep 60; }
  # shellcheck disable=SC2329 # Aufruf über trap
  stopped() {
    if [ -z "$encrypted" ]; then
      echo "ABGEBROCHEN, die Daten sind unverändert. Neustart in 60 Sekunden."; sleep 60
    else
      echo "ABGEBROCHEN. Den Server beim Hoster neu installieren lassen."; sleep infinity
    fi
    restart
  }
  trap stopped EXIT

  say "Systemplatte $ROOT verschlüsseln. Nicht ausschalten."
  for _ in 1 2 3 4 5; do umount -R /oldroot 2>/dev/null && break; sleep 1; done
  if grep -q "^$ROOT " /proc/mounts; then fail "$ROOT ist noch eingehängt."; fi
  e2fsck -fy "$ROOT" || [ $? -le 1 ] || fail "Das Dateisystem ist beschädigt."
  sectors="$(blockdev --getsz "$ROOT")"
  if [ -n "$SPLIT" ]; then sectors=$(((sectors - 2097152) / 2048 * 2048)); fi # 1 GiB für /boot
  resize2fs "$ROOT" "$((sectors / 2 - 32768))K" # 32 MiB für den LUKS-Kopf
  encrypted=1
  if [ -n "$SPLIT" ]; then
    start="$(cat "/sys/class/block/${ROOT#/dev/}/start")"
    echo ",$sectors" | sfdisk -q --no-reread -N "$PART" "$DISK"
    before="$(ls /sys/class/block)"
    echo "start=$((start + sectors)),size=2097152,type=linux" | sfdisk -q --no-reread -a "$DISK"
    blockdev --rereadpt "$DISK"
    sleep 2
    BOOT="/dev/$(comm -13 <(echo "$before") <(ls /sys/class/block))"
    blkdiscard -f -z "$BOOT" # hier lagen vorher unverschlüsselte Dateien
    mkfs.ext4 -q -F -L BOOT "$BOOT"
    link_uuid "$BOOT"
  fi
  # Ohne Absicherung gegen Stromausfall, das ist viel schneller: Der Server ist frisch und hat noch keine Daten.
  cryptsetup reencrypt --encrypt --type luks2 --batch-mode --resilience none --reduce-device-size 32M \
    --progress-frequency 15 --key-file /key "$ROOT"
  cryptsetup open --key-file /key "$ROOT" root
  resize2fs /dev/mapper/root

  say "Start vom verschlüsselten System einrichten"
  mkdir /mnt
  mount /dev/mapper/root /mnt
  if [ -n "$SPLIT" ]; then
    mkdir /newboot
    mount "$BOOT" /newboot
    cp -ax /mnt/boot/. /newboot/
    umount /newboot
    find /mnt/boot -mindepth 1 -delete
    mkdir -p /mnt/boot
    { # /boot vor /boot/efi
      grep -vE '[[:space:]]/boot/efi[[:space:]]' /fstab
      echo "UUID=$(blkid -s UUID -o value "$BOOT") /boot ext4 defaults 0 2"
      grep -E '[[:space:]]/boot/efi[[:space:]]' /fstab || true
    } >/mnt/etc/fstab
  fi
  for dir in dev proc sys run; do mount --rbind "/$dir" "/mnt/$dir"; done
  uuid="$(cryptsetup luksUUID "$ROOT")"
  link_uuid "$ROOT"
  if [ -e /mnt/usr/bin/dracut ]; then
    echo "root UUID=$uuid none luks,x-initrd.attach,tries=0" >>/mnt/etc/crypttab
    echo 'add_dracutmodules+=" crypt clevis network "' >/mnt/etc/dracut.conf.d/90-malerhub.conf
    kernel="rd.luks.name=$uuid=root rd.luks.options=tries=0 rd.neednet=1 $IP_ARG"
  else
    echo "root UUID=$uuid none luks,initramfs,tries=0" >>/mnt/etc/crypttab
    kernel="$IP_ARG"
  fi
  # Manche Images starten an der Startumgebung vorbei direkt von der Partition, das geht verschlüsselt nicht.
  rm -f /mnt/etc/default/grub.d/40-force-partuuid.cfg
  # shellcheck disable=SC2016 # soll erst GRUB auflösen
  printf '# malerhub encrypt: Netzwerk beim Start für den Tang-Server, Passwortabfrage auf dem Bildschirm (Web-Konsole)\nGRUB_CMDLINE_LINUX_DEFAULT="$GRUB_CMDLINE_LINUX_DEFAULT %s console=tty1"\n' \
    "$kernel" >/mnt/etc/default/grub.d/90-malerhub.cfg
  # shellcheck disable=SC2016 # löst erst die Shell im neuen System auf
  chroot /mnt /bin/bash -euc '
    mount -a
    clevis luks bind -y -d "$1" -k - tang "$2" <"$3"
    if [ -n "$4" ]; then
      [ ! -d /usr/lib/grub/i386-pc ] || [ -d /sys/firmware/efi ] || grub-install --target=i386-pc "$5"
      [ ! -d /sys/firmware/efi ] || grub-install --target=x86_64-efi --no-nvram
    fi
    if [ -e /usr/bin/dracut ]; then dracut --force --regenerate-all; else update-initramfs -u -k all; fi
    update-grub
  ' - "$ROOT" "$(cat /tang)" /run/malerhub-key "$SPLIT" "$DISK"
  rm -f /run/malerhub-key
  say "Fertig, das verschlüsselte System startet"
  cp /log /mnt/var/log/malerhub-encrypt.log
  trap - EXIT
  sync
  umount -R /mnt || true
  restart
fi

# ===== Teil 1: im laufenden System =============================================================================
[ "$(id -u)" = 0 ] || fail "Als root ausführen."
root="$(findmnt -no SOURCE /)"
grub_config=/etc/default/grub.d/90-malerhub.cfg
device=""
if [ "$root" = /dev/mapper/root ]; then device="$(cryptsetup status root | awk '$1 == "device:" { print $2 }')"; fi

# Netzwerk beim Start: wie jetzt, also automatisch (DHCP) oder mit fester Adresse.
ip_argument() {
  local card address gateway mask name names key
  card="$(ip -4 route show default | grep -o 'dev [^ ]*' | cut -d' ' -f2 | head -1)"
  [ -n "$card" ] || fail "Keine IPv4-Verbindung nach außen gefunden. Es wurde nichts geändert."
  if ! ip -4 route show default | grep -vc 'proto dhcp' >/dev/null; then
    # initramfs-tools nimmt sonst irgendeine Karte, z. B. die eines privaten Netzes. DHCP ist dort der Standard, mit
    # "ip=dhcp" sucht Clevis vergeblich eine Karte namens "dhcp".
    if [ -e /usr/bin/dracut ]; then echo "ip=dhcp"; else echo "BOOTIF=01-$(tr : - <"/sys/class/net/$card/address")"; fi
    return
  fi
  address="$(ip -4 -j addr show dev "$card" scope global | jq -r '.[0].addr_info[0] | "\(.local)/\(.prefixlen)"')"
  gateway="$(ip -4 route show default | grep -o 'via [^ ]*' | cut -d' ' -f2 | head -1)"
  # Manche Hoster geben einzelne Adressen (/32) mit einem Gateway außerhalb. Das kann die Startumgebung nicht, darum das
  # Netz so weit vergrößern, dass es das Gateway enthält.
  mask="$(python3 -c 'import ipaddress, sys
net = ipaddress.ip_interface(sys.argv[1]).network
while ipaddress.ip_address(sys.argv[2]) not in net: net = net.supernet()
print(net.netmask) if net.prefixlen >= 16 else sys.exit(1)' "$address" "$gateway")" ||
    fail "Das Gateway $gateway liegt zu weit außerhalb des Netzes von $address, der Server käme beim Start nicht zum Tang-Server. Es wurde nichts geändert."
  # Der Name, den die Karte beim Start bekommt. Danach benennen manche Images sie um.
  name="$card"
  if ! grep -q 'net.ifnames=0' /proc/cmdline; then
    names="$(udevadm info -q property "/sys/class/net/$card")"
    for key in ID_NET_NAME_PATH ID_NET_NAME_SLOT ID_NET_NAME_ONBOARD; do name="$(sed -n "s/^$key=//p" <<<"$names" | grep . || echo "$name")"; done
  fi
  echo "ip=${address%/*}::$gateway:$mask::$name:none"
}

# Käme der Server nach einem Neustart von selbst wieder? Ändert nichts (für malerhub reboot-if-needed).
if [ "${1:-}" = check ]; then
  [ -n "$device" ] || exit 0
  address="$(sed -n 's/.* ip=\([0-9.]*\)::.*/\1/p' "$grub_config")"
  if [ -n "$address" ] && ! ip -4 -o addr | grep -cF " $address/" >/dev/null; then
    echo "Die Adresse des Servers hat sich geändert. Noch einmal ausführen: malerhub encrypt"
    exit 1
  fi
  for _ in 1 2 3; do
    for slot in $(clevis luks list -d "$device" | cut -d: -f1); do
      if timeout 20 clevis luks pass -d "$device" -s "$slot" 2>/dev/null |
        cryptsetup open --test-passphrase --key-file - "$device" 2>/dev/null; then exit 0; fi
    done
    sleep 5
  done
  echo "Der Tang-Server gibt den Schlüssel nicht heraus."
  exit 1
fi

# Reste eines abgebrochenen Laufs: Damit würde der nächste beliebige Neustart verschlüsseln.
rm -f /run/initramfs/shutdown /run/initramfs/key /run/malerhub-key

read -rp "Adresse des Tang-Servers (z. B. http://203.0.113.9:7500): " url
[[ "$url" =~ ^http://[0-9]+(\.[0-9]+){3}(:[0-9]+)?$ ]] || fail "Bitte mit IPv4-Adresse angeben, beim Start gibt es noch keine Namensauflösung."
read -rp "Fingerabdruck seines Schlüssels (tang-show-keys): " thumbprint
[[ "$thumbprint" =~ ^[A-Za-z0-9_-]{43}$ ]] || fail "Das ist kein Fingerabdruck (43 Zeichen)."

export DEBIAN_FRONTEND=noninteractive
packages=(clevis clevis-luks cryptsetup-bin e2fsprogs fdisk)
if [ -e /usr/bin/dracut ]; then packages+=(clevis-dracut clevis-systemd dracut-network); else packages+=(clevis-initramfs cryptsetup-initramfs); fi
apt-get update -q >/dev/null
apt-get install -y -q "${packages[@]}" >/dev/null

adv="$(curl -sf -m 10 "$url/adv/$thumbprint")" || fail "Der Tang-Server antwortet nicht oder hat einen anderen Schlüssel. Ist dort die Adresse dieses Servers freigegeben?"
tang="$(jq -nc --arg url "$url" --arg thp "$thumbprint" --argjson adv "$adv" '{url: $url, thp: $thp, adv: $adv}')"
# Einmal ganz durchspielen, bevor sich etwas ändert.
[ "$(clevis encrypt tang "$tang" <<<probe | timeout 20 clevis decrypt)" = probe ] || fail "Die Probe mit dem Tang-Server ist gescheitert."

if [ -n "$device" ]; then
  say "Schon verschlüsselt. Tang-Server und eigene Adresse neu eintragen"
  ip_arg="$(ip_argument)"
  old="$(clevis luks list -d "$device" | cut -d: -f1)"
  read -rsp "Notfall-Passwort: " passphrase; echo
  printf %s "$passphrase" | cryptsetup open --test-passphrase --key-file - "$device" || fail "Falsches Passwort, nichts geändert."
  printf %s "$passphrase" | clevis luks bind -y -d "$device" -k - tang "$tang"
  sed -i -E "s/ (ip|BOOTIF)=[^ ]+ console=/ $ip_arg console=/" "$grub_config"
  update-grub
  for slot in $old; do clevis luks unbind -f -d "$device" -s "$slot"; done
  say "Eingetragen ist jetzt nur noch $url."
  exit 0
fi

type="$(lsblk -dno TYPE "$root")"
if [ "$type" != part ] || [ "$(findmnt -no FSTYPE /)" != ext4 ]; then fail "Geht nur mit einer einfachen ext4-Partition, hier: $root ($type). Es wurde nichts geändert."; fi
[ -z "$(find /var/lib/docker/volumes -mindepth 1 -maxdepth 1 -type d 2>/dev/null)" ] || fail "Auf dem Server gibt es schon Daten. Vor der ersten Instanz (malerhub new) verschlüsseln, auf einem frischen Server."
others="$({
  # Auch abgeschaltete: systemd nimmt Swap-Partitionen beim Start von selbst in Betrieb.
  lsblk -rno PATH,TYPE,FSTYPE | awk '$2 == "part" && $3 == "swap" { print $1 " (swap)" }'
  findmnt -rno SOURCE,TARGET | awk '$1 ~ /^\/dev\// && $1 !~ /^\/dev\/loop/ && $1 !~ /\[/ && $2 != "/" && $2 != "/boot" && $2 != "/boot/efi" { print $1 " (" $2 ")" }'
} | sort -u)"
[ -z "$others" ] || fail "Diese Partitionen blieben unverschlüsselt: $(paste -sd, <<<"$others"). Eine Swap-Partition abschalten (swapoff -a), aus /etc/fstab entfernen und löschen (sfdisk --delete <platte> <nummer>). Es wurde nichts geändert."
disk="/dev/$(lsblk -dno PKNAME "$root")"
split=""
mountpoint -q /boot || split=1
[ -z "$split" ] || [ "$(df --output=avail -BM / | tail -1 | tr -dc 0-9)" -gt 3000 ] || fail "Zu wenig Platz für eine eigene Startpartition."

ip_arg="$(ip_argument)"

# Nur Buchstaben, die auf deutscher, amerikanischer und französischer Tastatur gleich liegen: Welche an der Konsole des
# Hosters gilt, ist oft unklar (OVH: us oder fr). 24 Zeichen aus 18 sind 100 Bit.
passphrase="$(tr -dc 'b-knpr-vx' </dev/urandom | head -c 24 || true)"
minutes=$(($(blockdev --getsize64 "$root") / 200000000 / 60 + 3))
cat <<TEXT

Notfall-Passwort: $passphrase

Jetzt im Passwort-Manager speichern. Es wird nur dieses eine Mal angezeigt. Fällt der Tang-Server aus, startet der
Server nur noch damit (Eingabe an der Konsole im Kundenbereich des Hosters).
Danach startet der Server neu und verschlüsselt $root. Das dauert etwa $minutes Minuten, SSH ist so lange weg.
TEXT
read -rp "Zur Kontrolle das gespeicherte Passwort einfügen: " again
[ "$again" = "$passphrase" ] || fail "Stimmt nicht überein. Es wurde nichts geändert."

# Kleines System im Arbeitsspeicher, in das systemd beim Herunterfahren wechselt.
ram=/run/initramfs
mountpoint -q "$ram" || { mkdir -p "$ram"; mount -t tmpfs -o mode=700,size=300M malerhub-encrypt "$ram"; }
for bin in bash env blkdiscard blkid blockdev cat chroot comm cp cryptsetup e2fsck find grep ln ls mkdir mkfs.ext4 mount resize2fs rm sed sfdisk sleep sync tee umount; do
  path="$(command -v "$bin")"
  install -D "$(realpath "$path")" "$ram/usr/bin/$bin"
  ldd "$path" | grep -o '/[^ ]*' | while read -r lib; do [ -e "$ram$lib" ] || install -D "$lib" "$ram$lib"; done
done
lib="$(ldconfig -p | awk '/libgcc_s.so.1 / && !found { print $NF; found = 1 }')"
install -D "$lib" "$ram$lib"
[ -e "$ram/bin" ] || ln -s usr/bin "$ram/bin"
mkdir -p "$ram"/{etc,oldroot,tmp,proc,sys,dev,run}
cp /etc/mke2fs.conf "$ram/etc/"
cp /etc/fstab "$ram/fstab"
printf %s "$passphrase" >"$ram/key"
(umask 077; printf %s "$passphrase" >/run/malerhub-key)
printf %s "$tang" >"$ram/tang"
printf '%s=%q\n' ROOT "$root" DISK "$disk" PART "$(cat "/sys/class/block/${root#/dev/}/partition")" SPLIT "$split" IP_ARG "$ip_arg" >"$ram/plan"
# Danach lässt sich kein Kernel-Modul mehr laden.
modprobe -a dm_crypt vfat nls_iso8859-1
cryptsetup benchmark -c aes-xts-plain64 -s 512 >/dev/null
# Erst jetzt scharf: Ab hier verschlüsselt jeder Neustart.
install -m 700 "$0" "$ram/shutdown"
say "Neustart"
systemctl reboot || {
  rm -f "$ram/shutdown" "$ram/key" /run/malerhub-key
  fail "Der Neustart wurde abgelehnt, vermutlich laufen gerade Updates. Es wurde nichts geändert, später noch einmal versuchen."
}
