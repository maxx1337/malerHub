#!/usr/bin/env bash
# Was MalerHub auf einem mit setup.sh eingerichteten Server braucht: Benutzer, Ordner, Alarmweg der
# Plattenwarnung. Idempotent, als root:
#   sudo infra/server/setup-malerhub.sh
set -euo pipefail
umask 022

die() { echo "ABBRUCH: $*" >&2; exit 1; }
[ "$(id -u)" = "0" ] || die "als root ausführen (sudo)."
getent group docker >/dev/null || die "Docker fehlt, erst setup.sh ausführen."

# Ohne Passwort und ohne SSH: Wechsel nur mit "sudo -iu malerhub". Achtung: Gruppe docker = root-Rechte.
id malerhub >/dev/null 2>&1 || useradd --create-home --shell /bin/bash malerhub
usermod -aG docker malerhub
install -d -o malerhub -g malerhub -m 0750 /opt/malerhub /opt/malerhub-staging /opt/malerhub-proxy
install -d -o malerhub -g malerhub -m 0755 /var/lib/malerhub
install -d -m 0755 /etc/malerhub

# Volle Platte über denselben Weg melden wie gescheiterte Backups (infra/systemd/malerhub-alert@.service).
install -d /etc/systemd/system/disk-check.service.d
cat >/etc/systemd/system/disk-check.service.d/override.conf <<'CONF'
# Angelegt von infra/server/setup-malerhub.sh.
[Unit]
OnFailure=malerhub-alert@%n.service
CONF
systemctl daemon-reload
echo "Benutzer malerhub und Ordner sind angelegt."
