#!/usr/bin/env bash
# Richtet einen frisch installierten Ubuntu-Server ein, wenn der Hoster kein Feld für Cloud-init hat (z. B. OVH VPS).
# Wendet dieselbe Datei an, die sonst beim ersten Start läuft: cloud-init.yaml. Beliebig oft aufrufbar, als root:
#   git clone https://github.com/maxx1337/malerhub.git /opt/malerhub && /opt/malerhub/server/setup-host.sh
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
fail() { echo "FEHLER: $*" >&2; exit 1; }
say() { printf '\n==> %s\n' "$*"; }

[ "$(id -u)" = 0 ] || fail "Als root ausführen (vorher: sudo -i)."
grep -qs '^ID=ubuntu$' /etc/os-release || fail "Das ist kein Ubuntu."
[ "$PWD" = /opt/malerhub/server ] || fail "Der Code muss unter /opt/malerhub liegen."
# Danach geht die Anmeldung nur noch mit Schlüssel. Ohne einen wäre niemand mehr hineingekommen.
user="${SUDO_USER:-root}"
[ "$user" != root ] || [ -s /root/.ssh/authorized_keys ] || user="$(logname 2>/dev/null || echo root)"
grep -qsE '^[^#]*(ssh-|ecdsa-|sk-)' "$(getent passwd "$user" | cut -d: -f6)/.ssh/authorized_keys" ||
  fail "Für den Benutzer $user ist kein SSH-Schlüssel hinterlegt, du würdest dich aussperren. Zuerst vom eigenen Rechner: ssh-copy-id $user@<adresse>"

say "Pakete aktualisieren und installieren (einige Minuten)"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
apt-get update -q >/dev/null
apt-get install -y -q python3-yaml >/dev/null
apt-get upgrade -y -q -o Dpkg::Options::=--force-confold >/dev/null
config() { python3 -c 'import sys, yaml; config = yaml.safe_load(open("cloud-init.yaml")); exec(sys.argv[1])' "$1"; }
# Reihenfolge wie bei Cloud-init: erst die Einstellungen, dann die Dienste, damit sie gleich damit starten.
config '
import os
for f in config["write_files"]:
    os.makedirs(os.path.dirname(f["path"]), exist_ok=True)
    open(f["path"], "w").write(f["content"])'
mapfile -t packages < <(config 'print("\n".join(config["packages"]))')
apt-get install -y -q -o Dpkg::Options::=--force-confold "${packages[@]}" >/dev/null

if [ -z "$(swapon --show --noheadings)" ]; then
  say "Auslagerungsdatei"
  swapfile="$(config 'print(config["swap"]["filename"])')"
  fallocate -l "$(config 'print(config["swap"]["size"])')" "$swapfile"
  chmod 600 "$swapfile"
  mkswap "$swapfile" >/dev/null
  swapon "$swapfile"
  echo "$swapfile none swap sw 0 0" >>/etc/fstab
fi

say "Dienste einrichten"
commands="$(mktemp)"
config 'print("set -e"); print("\n".join(config["runcmd"]))' >"$commands"
sh "$commands"
rm -f "$commands"
say "Fertig. In einem zweiten Fenster prüfen, ob die Anmeldung per SSH noch klappt, erst dann dieses schließen."
