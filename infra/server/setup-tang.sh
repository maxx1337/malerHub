#!/usr/bin/env bash
# Tang auf dem Monitoring-Server: gibt dem App-Server beim Start den Schlüssel für seinen verschlüsselten Speicher
# frei (ADR 0037). Erreichbar nur für den App-Server. Nach setup.sh, idempotent, als root:
#   sudo APP_SERVER_ADDR=203.0.113.7 infra/server/setup-tang.sh
#
#   APP_SERVER_ADDR  IP-Adresse des App-Servers, mehrere mit Leerzeichen (Pflicht)
#   TANG_PORT        Standard 7500, darf in der Firewall nicht schon offen sein (80, 443, SSH)
set -euo pipefail
umask 022

port="${TANG_PORT:-7500}"
note="# Angelegt von infra/server/setup-tang.sh. Ein erneuter Lauf überschreibt Änderungen an dieser Datei."
die() { echo "ABBRUCH: $*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "als root ausführen (sudo)."
[[ "$port" =~ ^[1-9][0-9]{0,4}$ && "$port" -le 65535 ]] || die "TANG_PORT muss eine Zahl von 1 bis 65535 sein."
grep -qs '^include "/etc/nftables.d/\*.nft"' /etc/nftables.conf || die "Firewall fehlt oder ist alt, erst setup.sh ausführen."
[ ! -e /var/lib/luks/storage.img ] || die "das ist der App-Server. Tang gehört auf den Monitoring-Server, sonst schützt die Verschlüsselung nicht."
# Ist der Port schon für andere offen, schränkt die Regel für den App-Server nichts mehr ein.
install -d /etc/nftables.d
while read -r range; do
  if [ "$port" -ge "${range%-*}" ] && [ "$port" -le "${range#*-}" ]; then
    die "Port $port ist in der Firewall schon freigegeben, Tang wäre für andere erreichbar. Anderen TANG_PORT wählen."
  fi
done < <(find /etc/nftables.conf /etc/nftables.d -type f ! -name tang.nft -exec grep -hv '^[[:space:]]*#' {} + |
  grep -oE 'dport (\{[^}]*\}|[0-9-]+)' | grep -oE '[0-9]+(-[0-9]+)?')
rules=""
for addr in ${APP_SERVER_ADDR:-}; do
  # Nur einzelne Adressen: Namen und ganze Netze öffneten den Port für andere.
  if [[ "$addr" =~ ^[0-9]+(\.[0-9]+){3}$ ]]; then family=ip
  elif [[ "$addr" == *:* && "$addr" =~ ^[0-9A-Fa-f:]+$ ]]; then family=ip6
  else die "APP_SERVER_ADDR ist keine IP-Adresse."; fi
  rules+="add rule inet filter input $family saddr $addr tcp dport $port accept"$'\n'
done
[ -n "$rules" ] || die "APP_SERVER_ADDR fehlt, z. B. sudo APP_SERVER_ADDR=203.0.113.7 $0"

# Firewall zuerst: Der Port ist zu, bis genau diese Adresse freigegeben ist.
old="$(cat /etc/nftables.d/tang.nft 2>/dev/null || true)"
printf '%s\n%s' "$note" "$rules" >/etc/nftables.d/tang.nft
if ! nft -c -f /etc/nftables.conf; then
  if [ -n "$old" ]; then printf '%s\n' "$old" >/etc/nftables.d/tang.nft; else rm -f /etc/nftables.d/tang.nft; fi
  die "Firewall-Regel ungültig, nichts geändert."
fi
systemctl reload nftables

# Vor der Installation, sonst belegte der Dienst sofort Port 80.
install -d /etc/systemd/system/tangd.socket.d
cat >/etc/systemd/system/tangd.socket.d/override.conf <<CONF
$note
[Socket]
ListenStream=
ListenStream=$port
CONF
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q tang jose curl
systemctl daemon-reload
systemctl enable -q tangd.socket
systemctl restart tangd.socket
# Die erste Anfrage erzeugt die Schlüssel, falls das Paket es nicht schon getan hat.
curl -sf -m 10 -o /dev/null "http://127.0.0.1:$port/adv" || die "Tang antwortet nicht: journalctl -u 'tangd@*'"
thumbprint="$(tang-show-keys "$port")"

cat <<TEXT

Tang läuft auf Port $port, freigegeben nur für APP_SERVER_ADDR. Auf dem App-Server verwenden:
  TANG_URL=http://<adresse-dieses-servers>:$port
  TANG_THUMBPRINT=$thumbprint
Der Fingerabdruck ist nicht geheim. Keine Snapshots dieses Servers beim selben Anbieter wie der App-Server.
TEXT
