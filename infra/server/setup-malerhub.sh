#!/usr/bin/env bash
# Was MalerHub auf einem mit setup.sh eingerichteten Server braucht: Benutzer, Ordner, Alarmweg der
# Plattenwarnung. Idempotent, als root:
#   sudo infra/server/setup-malerhub.sh
set -euo pipefail
umask 022

here="$(cd "$(dirname "$0")" && pwd)"
die() { echo "ABBRUCH: $*" >&2; exit 1; }
[ "$(id -u)" = "0" ] || die "als root ausführen (sudo)."
if [ -e /var/lib/luks/storage.img ] && ! mountpoint -q /opt; then die "der verschlüsselte Speicher ist gesperrt. Erst: sudo storage-unlock --passphrase"; fi
getent group docker >/dev/null || die "Docker fehlt, erst setup.sh ausführen."

# Ohne Passwort und ohne SSH: Wechsel nur mit "sudo -iu malerhub". Achtung: Gruppe docker = root-Rechte.
id malerhub >/dev/null 2>&1 || useradd --create-home --shell /bin/bash malerhub
# Mit setup-storage.sh ist das Home schon als leerer Einhängepunkt da, useradd richtet es dann nicht ein.
if [ "$(stat -c %U /home/malerhub)" != "malerhub" ]; then
  cp -rT /etc/skel /home/malerhub
  chown -R malerhub:malerhub /home/malerhub
  chmod 0750 /home/malerhub
fi
usermod -aG docker malerhub
install -d -o malerhub -g malerhub -m 0750 /opt/malerhub /opt/malerhub-staging /opt/malerhub-proxy
install -d -o malerhub -g malerhub -m 0755 /var/lib/malerhub
install -d -o malerhub -g malerhub -m 0750 /var/lib/malerhub/deployments
install -d -m 0755 /etc/malerhub
install -m 0755 "$here/malerhub-release.sh" /usr/local/sbin/malerhub-release

# Volle Platte und fehlende Freigabe des Speichers über denselben Weg melden wie gescheiterte Backups
# (infra/systemd/malerhub-alert@.service).
for service in disk-check storage-reboot; do
  install -d "/etc/systemd/system/$service.service.d"
  cat >"/etc/systemd/system/$service.service.d/override.conf" <<'CONF'
# Angelegt von infra/server/setup-malerhub.sh.
[Unit]
OnFailure=malerhub-alert@%n.service
CONF
done
# Der Neustart um 22:00 wartet auf ein laufendes Deployment.
cat >>/etc/systemd/system/storage-reboot.service.d/override.conf <<'CONF'
After=malerhub-release@malerhub.service malerhub-release@malerhub-staging.service
CONF
systemctl daemon-reload
echo "Benutzer malerhub und Ordner sind angelegt."
