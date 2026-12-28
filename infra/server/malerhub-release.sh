#!/usr/bin/env bash
# Liefert den aktuellen Stand von main aus, auf dem Server /usr/local/sbin/malerhub-release (setup-malerhub.sh):
#   sudo malerhub-release                     Produktion (/opt/malerhub)
#   sudo malerhub-release malerhub-staging    andere Instanz (Ordner in /opt)
# Startet den Dienst malerhub-release@<ordner> und zeigt sein Protokoll. Bricht die SSH-Verbindung ab, läuft das
# Deployment weiter; derselbe Befehl zeigt es wieder an. Geprüft wird in infra/scripts/release.sh.
set -euo pipefail
[ "$(id -u)" = "0" ] || { echo "als root ausführen (sudo)." >&2; exit 1; }
name="${1:-malerhub}"
if [ $# -gt 1 ] || ! [[ "$name" =~ ^malerhub(-[a-z0-9]+)*$ ]]; then sed -n '2,4s/^# \{0,1\}//p' "$0" >&2; exit 2; fi
[ -x "/opt/$name/infra/scripts/release.sh" ] || { echo "/opt/$name ist keine Instanz." >&2; exit 1; }

unit="malerhub-release@$name.service"
log="/var/lib/malerhub/deployments/$name.log"
if [ "$(systemctl show -p ActiveState --value "$unit")" = "activating" ]; then
  echo "Es läuft schon ein Deployment, Anzeige von Anfang an:"
else
  rm -f "$log"
fi
systemctl start "$unit" 2>/dev/null &
job=$!
trap 'echo; echo "Anzeige beendet, das Deployment läuft weiter. Wieder ansehen: sudo malerhub-release $name"; exit 130' INT
tail -n +1 -F --pid="$job" "$log" 2>/dev/null || true
if wait "$job"; then exit 0; fi
# Der Fehler steht oben. Sonst meldete check.sh ihn weiter als gescheiterten Dienst.
systemctl reset-failed "$unit" 2>/dev/null || true
echo "Deployment nicht abgeschlossen. Protokoll: $log" >&2
exit 1
