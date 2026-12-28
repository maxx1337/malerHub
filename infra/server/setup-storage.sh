#!/usr/bin/env bash
# Verschlüsselter Speicher für alles mit Daten oder Secrets (App-Server, ADR 0037). Nach setup.sh und vor
# setup-malerhub.sh ausführen, solange noch keine Daten auf dem Server liegen. Idempotent, als root:
#   sudo TANG_URL=http://203.0.113.9:7500 TANG_THUMBPRINT=… infra/server/setup-storage.sh
#
#   TANG_URL         Adresse des Tang-Servers (Ausgabe von setup-tang.sh auf dem Monitoring-Server)
#   TANG_THUMBPRINT  Fingerabdruck seines Schlüssels (ebenso)
#   STORAGE_GB       Größe der Containerdatei, Standard 50 (nur beim ersten Lauf)
#   SWAP_GB          Auslagerungsdatei im verschlüsselten Speicher, Standard 4, 0 = keine
#
# Weitere Läufe brauchen keine Angaben. Mit neuer TANG_URL oder neuem TANG_THUMBPRINT wird der Speicher an den
# neuen Tang-Schlüssel gebunden, das fragt nach dem Notfall-Passwort. Das Passwort wird verdeckt gelesen und
# weder ausgegeben noch gespeichert.
set -euo pipefail
umask 022

here="$(cd "$(dirname "$0")" && pwd)"
image=/var/lib/luks/storage.img
conf=/etc/luks-storage.conf
root=/srv/storage
# Reihenfolge = Einhängereihenfolge. Docker ab 29 legt Images in /var/lib/containerd ab.
dirs=(/var/lib/docker /var/lib/containerd /opt /etc/malerhub /var/lib/malerhub /home/malerhub)
note="# Angelegt von infra/server/setup-storage.sh. Ein erneuter Lauf überschreibt Änderungen an dieser Datei."

step() { printf '\n==> %s\n' "$*"; }
die() { echo "ABBRUCH: $*" >&2; exit 1; }
target() { echo "$root/$(tr / - <<<"${1#/}")"; }
# Quelle eines Einhängepunkts, bei Ordnern mit Unterpfad: /dev/mapper/storage[/opt]. Mehrere übereinander = mehrere Zeilen.
source_of() { findmnt -n -o SOURCE --mountpoint "$1"; }
unit() { systemd-escape --path --suffix=mount "$1"; }

# --- Vorprüfungen (noch keine Änderung) -------------------------------------------------------
[ "$(id -u)" = "0" ] || die "als root ausführen (sudo)."
command -v docker >/dev/null || die "Docker fehlt, erst setup.sh ausführen."
STORAGE_GB="${STORAGE_GB:-50}"
SWAP_GB="${SWAP_GB:-4}"
[[ "$STORAGE_GB" =~ ^[1-9][0-9]*$ && "$SWAP_GB" =~ ^[0-9]+$ ]] || die "STORAGE_GB und SWAP_GB müssen Zahlen sein."
[ "$SWAP_GB" -lt "$STORAGE_GB" ] || die "SWAP_GB muss kleiner als STORAGE_GB sein."
saved() { sed -n "s/^$1=//p" "$conf" 2>/dev/null || true; }
TANG_URL="${TANG_URL:-$(saved TANG_URL)}"
TANG_THUMBPRINT="${TANG_THUMBPRINT:-$(saved TANG_THUMBPRINT)}"
[[ "$TANG_URL" =~ ^http://[][A-Za-z0-9.:-]+$ ]] || die "TANG_URL fehlt oder ist ungültig, z. B. http://203.0.113.9:7500"
[[ "$TANG_THUMBPRINT" =~ ^[A-Za-z0-9_-]{43}$ ]] || die "TANG_THUMBPRINT fehlt oder ist ungültig (Ausgabe von setup-tang.sh)."
begin="# --- setup-storage.sh: Anfang (nicht von Hand ändern) ---"
end="# --- setup-storage.sh: Ende ---"
foreign_fstab() { sed "/^$begin\$/,/^$end\$/d" /etc/fstab; }
# Was hier schon eingehängt ist, muss aus dem verschlüsselten Speicher kommen. Sonst schriebe Docker im Klartext, z. B.
# auf eine eigene Partition unter /var/lib/docker, und auch die systemd-Regeln merkten nichts.
for dir in "$root" "${dirs[@]}"; do
  [ ! -L "$dir" ] || die "$dir ist ein Link. Erst durch einen echten Ordner ersetzen."
  [ -z "$(foreign_fstab | awk -v d="$dir" '$1 !~ /^#/ && ($2 == d || index($2, d "/") == 1)')" ] ||
    die "/etc/fstab hat schon einen eigenen Eintrag für $dir. Erst entfernen."
  if mountpoint -q "$dir"; then
    expected=/dev/mapper/storage
    [ "$dir" = "$root" ] || { expected="$(target "$dir")"; expected="/dev/mapper/storage[${expected#"$root"}]"; }
    [ "$(source_of "$dir")" = "$expected" ] || die "auf $dir ist etwas anderes als der verschlüsselte Speicher eingehängt. Erst aushängen."
  elif findmnt -rn -o TARGET | grep -q "^$dir/"; then
    die "unter $dir ist schon etwas eingehängt. Erst aushängen."
  fi
done
if [ -e "$image" ]; then
  mountpoint -q "$root" || [ ! -e /etc/systemd/system/storage-unlock.service ] || [ -e /dev/mapper/storage ] ||
    die "der Speicher ist gesperrt. Erst entsperren: sudo storage-unlock --passphrase"
else
  # Was schon unverschlüsselt auf der Platte stand, bliebe nach dem Umzug in freien Blöcken lesbar.
  [ -z "$(docker ps -aq)$(docker volume ls -q)" ] || die "es gibt schon Container oder Volumes. Nur auf einem Server ohne Daten einrichten."
  for dir in /opt/malerhub* /etc/malerhub /var/lib/malerhub; do
    [ -z "$(find "$dir" -mindepth 1 -print -quit 2>/dev/null)" ] || die "$dir ist nicht leer. Nur auf einem Server ohne Daten einrichten."
  done
  free_gb=$(($(df --output=avail -B1 /var/lib | tail -n 1) / 1000000000))
  [ "$free_gb" -ge $((STORAGE_GB + 5)) ] || die "nur $free_gb GB frei, nötig sind STORAGE_GB ($STORAGE_GB) plus 5."
fi
while read -r swap; do
  case "$swap" in "" | /swapfile | "$root"/* | /dev/zram*) ;; *) die "Auslagerung auf $swap ist unverschlüsselt. Erst abschalten (swapoff, /etc/fstab)." ;; esac
done < <(swapon --show=NAME --noheadings)
curl -sf -m 10 -o /dev/null "$TANG_URL/adv/$TANG_THUMBPRINT" ||
  die "Tang-Server antwortet nicht oder hat einen anderen Schlüssel. Firewall dort prüfen (setup-tang.sh mit der Adresse dieses Servers)."

passphrase=""
ask_new_passphrase() {
  local again
  echo "Notfall-Passwort festlegen: mindestens 20 Zeichen, nur Buchstaben ohne Umlaute, Ziffern, Leer- und Satzzeichen."
  echo "Am besten im Passwort-Manager erzeugen und dort sofort speichern."
  IFS= read -rsp "Notfall-Passwort: " passphrase; echo
  IFS= read -rsp "Wiederholen: " again; echo
  [ "$passphrase" = "$again" ] || die "die Eingaben sind verschieden."
  [ "${#passphrase}" -ge 20 ] || die "das Passwort ist zu kurz."
  LC_ALL=C grep -qE '^[ -~]+$' <<<"$passphrase" || die "nur ASCII-Zeichen, sonst scheitert die Eingabe an der Notfall-Konsole."
}
[ -e "$image" ] || ask_new_passphrase

step "Pakete"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q --no-install-recommends clevis clevis-luks cryptsetup-bin curl
# Der Agent hält für Snapshots des Hosters alle Dateisysteme an. Bei einem Dateisystem in einer Containerdatei
# kann das hängen bleiben. kdump schriebe bei einem Absturz den Arbeitsspeicher samt Schlüssel auf die Platte.
for package in qemu-guest-agent kdump-tools; do
  if dpkg-query -W -f '${Status}' "$package" 2>/dev/null | grep -q "ok installed"; then apt-get purge -y -q "$package"; fi
done

step "Keine Speicherabbilder auf der unverschlüsselten Platte"
systemctl mask -q --now apport.service 2>/dev/null || true
cat >/etc/sysctl.d/91-no-core-dumps.conf <<CONF
$note
kernel.core_pattern = |/bin/false
fs.suid_dumpable = 0
CONF
sysctl -q -p /etc/sysctl.d/91-no-core-dumps.conf

bind_tang() { # bind_tang <datei>: Passwort aus $passphrase
  printf '%s' "$passphrase" | clevis luks bind -y -d "$1" -k - tang \
    "$(jq -nc --arg url "$TANG_URL" --arg thp "$TANG_THUMBPRINT" '{url: $url, thp: $thp}')"
}
backup_header() { # Kopie für die Ablage außerhalb des Servers, im Home des aufrufenden Benutzers
  local home owner="${SUDO_USER:-root}"
  home="$(getent passwd "$owner" | cut -d: -f6)"
  header="$home/luks-header-backup.img"
  rm -f "$header"
  (umask 077 && cryptsetup luksHeaderBackup "$1" --header-backup-file "$header")
  chown "$owner:" "$header"
  chmod 600 "$header"
}
header=""

if [ ! -e "$image" ]; then
  step "Containerdatei ($STORAGE_GB GB)"
  install -d -m 0700 "$(dirname "$image")"
  # Erst unter anderem Namen, damit ein abgebrochener Lauf keine halbe Datei hinterlässt, die als fertig gilt.
  rm -f "$image.new"
  # Ganz belegt statt wachsend: Sonst liefe die Platte darunter voll und das Dateisystem darin ginge kaputt.
  fallocate -l "${STORAGE_GB}GB" "$image.new"
  chmod 600 "$image.new"
  printf '%s' "$passphrase" | cryptsetup luksFormat -q --type luks2 --label storage --key-file - "$image.new"
  bind_tang "$image.new"
  printf '%s' "$passphrase" | cryptsetup open --key-file - "$image.new" storage-new
  mkfs.ext4 -q -L storage /dev/mapper/storage-new
  cryptsetup close storage-new
  backup_header "$image.new"
  sync
  mv "$image.new" "$image"
elif [ "$TANG_URL $TANG_THUMBPRINT" != "$(saved TANG_URL) $(saved TANG_THUMBPRINT)" ]; then
  step "An den neuen Tang-Schlüssel binden"
  old_slots="$(clevis luks list -d "$image" | cut -d: -f1)"
  IFS= read -rsp "Notfall-Passwort: " passphrase; echo
  printf '%s' "$passphrase" | cryptsetup open --test-passphrase --key-file - "$image" || die "falsches Passwort, nichts geändert."
  bind_tang "$image"
  for slot in $old_slots; do clevis luks unbind -f -d "$image" -s "$slot"; done
  backup_header "$image"
fi
unset passphrase
cat >"$conf" <<CONF
$note
TANG_URL=$TANG_URL
TANG_THUMBPRINT=$TANG_THUMBPRINT
CONF

step "Entsperren beim Start"
install -m 0755 "$here/storage-unlock.sh" /usr/local/sbin/storage-unlock
install -m 0644 "$here/storage-unlock.service" "$here/storage-reboot.service" "$here/storage-reboot.timer" /etc/systemd/system/
systemctl daemon-reload
storage-unlock --check
systemctl enable -q storage-unlock
systemctl start storage-unlock

step "Einhängepunkte"
# nofail und _netdev: Der Start des Servers (vor allem SSH) wartet nicht auf den Speicher.
# device-timeout=0: Beim Warten auf den Tang-Server gibt systemd nicht nach 90 Sekunden auf.
install -d -m 0755 "$root"
{
  foreign_fstab
  echo "$begin"
  echo "/dev/mapper/storage $root ext4 defaults,nofail,_netdev,x-systemd.device-timeout=0,x-systemd.requires=storage-unlock.service 0 2"
  for dir in "${dirs[@]}"; do
    echo "$(target "$dir") $dir none bind,nofail,_netdev,x-systemd.requires-mounts-for=$root 0 0"
  done
  [ "$SWAP_GB" = "0" ] || echo "$root/swapfile none swap sw,nofail,_netdev,x-systemd.requires-mounts-for=$root 0 0"
  echo "$end"
} >/etc/fstab.new
chmod --reference=/etc/fstab /etc/fstab.new
mv /etc/fstab.new /etc/fstab
systemctl daemon-reload
if ! mountpoint -q "$root"; then
  chattr +i "$root"
  systemctl start "$(unit "$root")"
  # Direkt erreichbar ist der Speicher nur für root, die Ordner darin über ihre üblichen Pfade.
  chmod 0700 "$root"
fi

moved=0
for dir in "${dirs[@]}"; do
  mountpoint -q "$dir" && continue
  if [ "$moved" = 0 ]; then systemctl stop docker.socket docker containerd; moved=1; fi
  to="$(target "$dir")"
  if [ ! -e "$to" ]; then
    rm -rf "$to.new"
    if [ -d "$dir" ]; then cp -a "$dir" "$to.new"; else install -d -m 0755 "$to.new"; fi
    mv "$to.new" "$to"
  fi
  install -d "$dir"
  chattr -i "$dir"
  find "$dir" -xdev -mindepth 1 -delete
  # Zweite Sicherung neben den systemd-Regeln: Ohne eingehängten Speicher kann hier niemand etwas anlegen.
  chattr +i "$dir"
  systemctl start "$(unit "$dir")"
done

step "Docker startet nur mit eingehängtem Speicher"
for service in containerd docker; do
  install -d "/etc/systemd/system/$service.service.d"
  {
    echo "$note"
    echo "[Unit]"
    for dir in "${dirs[@]}"; do
      echo "RequiresMountsFor=$dir"
      echo "AssertPathIsMountPoint=$dir"
    done
  } >"/etc/systemd/system/$service.service.d/storage.conf"
done
systemctl daemon-reload
systemctl start containerd docker.socket docker

step "Auslagerungsdatei"
if swapon --show=NAME --noheadings | grep -qx /swapfile; then swapoff /swapfile; fi
rm -f /swapfile
sed -i '/^\/swapfile /d' /etc/fstab
if [ "$SWAP_GB" != "0" ] && [ ! -e "$root/swapfile" ]; then
  fallocate -l "${SWAP_GB}G" "$root/swapfile"
  chmod 600 "$root/swapfile"
  mkswap "$root/swapfile" >/dev/null
fi
systemctl daemon-reload
[ "$SWAP_GB" = "0" ] || systemctl start "$(systemd-escape --path --suffix=swap "$root/swapfile")"

step "Neustart um 22:00 nur, wenn der Tang-Server freigibt"
# unattended-upgrades startet sonst selbst neu, ohne die Freigabe zu prüfen. Eigene Datei nach der von setup.sh (52),
# damit ein erneuter Lauf von setup.sh das nicht zurücknimmt.
cat >/etc/apt/apt.conf.d/53unattended-upgrades-storage <<CONF
$note
Unattended-Upgrade::Automatic-Reboot "false";
CONF
if grep -qs '^MODE=reboot' /run/systemd/shutdown/scheduled; then shutdown -c; fi
systemctl enable -q --now storage-reboot.timer

step "Fertig"
if [ -n "$header" ]; then
  cat <<TEXT
Jetzt offline ablegen (Passwort-Manager, nicht auf einem der Server):
  1. das Notfall-Passwort
  2. die Sicherung des LUKS-Headers, vom eigenen Rechner aus: scp ${SUDO_USER:-root}@<server>:$header .
     danach auf dem Server löschen: rm $header
TEXT
fi
echo "Weiter mit setup-malerhub.sh, danach prüfen: sudo infra/server/check.sh"
