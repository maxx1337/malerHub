#!/usr/bin/env bash
# Reverse Proxy dieses Servers bedienen (als malerhub, z. B. in /opt/malerhub-proxy):
#   infra/proxy/proxy.sh up                                  starten oder nach einem Update neu laden
#   infra/proxy/proxy.sh add <projekt> <domain> [<domain> …] [--noindex] [--custom-domains]
#   infra/proxy/proxy.sh remove <projekt>                    Adressen und Netz einer Instanz entfernen
#   infra/proxy/proxy.sh list
# <projekt> = COMPOSE_PROJECT_NAME der Instanz. --noindex: nicht für Suchmaschinen (Staging, Demo).
# --custom-domains: eigene Adressen der Betriebe (ADR 0022), höchstens eine Instanz je Server.
# "add" und "remove" ändern den laufenden Caddy ohne Neustart, andere Instanzen bleiben erreichbar.
set -euo pipefail
umask 022
cd "$(dirname "$0")"
die() { echo "ABBRUCH: $*" >&2; exit 1; }

sites="${PROXY_SITES_DIR:-$PWD/sites}"
export PROXY_SITES_DIR="$sites"
[ -f .env ] || [ -n "${COMPOSE_ENV_FILES:-}" ] || die "infra/proxy/.env fehlt (Vorlage: infra/proxy/.env.example)."
mkdir -p "$sites"

instances() { find "$sites" -name '*.caddy' -printf '%f\n' | sed 's/\.caddy$//' | sort; }

# Netze der Instanzen für Compose, damit sie auch nach dem Neuerstellen des Containers verbunden sind.
write_networks() {
  local name
  {
    echo "# Erzeugt von infra/proxy/proxy.sh, nicht von Hand ändern."
    echo "services: { caddy: { networks: { public: {}"
    for name in $(instances); do echo "  , $name: {}"; done
    echo "} } }"
    echo "networks: { public: {}"
    for name in $(instances); do echo "  , $name: { name: $name-proxy, external: true }"; done
    echo "}"
  } >"$sites/networks.yaml.neu"
  mv "$sites/networks.yaml.neu" "$sites/networks.yaml"
}
# internal: kein Weg nach außen und für Caddy kein zweites Standard-Gateway.
ensure_network() { docker network inspect "$1-proxy" >/dev/null 2>&1 || docker network create --internal "$1-proxy" >/dev/null; }
container() { docker compose ps -q caddy 2>/dev/null; }
# Caddy übernimmt eine neue Konfiguration nur, wenn sie gültig ist. Sonst läuft die alte weiter.
reload() { docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1; }

[ -f "$sites/networks.yaml" ] || write_networks
command="${1:-}"
[ $# -eq 0 ] || shift
case "$command" in
  up)
    for name in $(instances); do ensure_network "$name"; done
    write_networks
    docker compose up -d --wait
    # Nach einem Update des Klons das geänderte Caddyfile laden (gleich nach dem Start braucht Caddy kurz).
    for _ in 1 2 3 4 5; do
      if output="$(reload)"; then echo "Proxy läuft."; exit 0; fi
      sleep 1
    done
    die "Caddy lehnt die Konfiguration ab: $output"
    ;;
  add)
    project="${1:-}"
    [[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "Aufruf: proxy.sh add <projekt> <domain> …"
    shift
    domains=()
    noindex=0
    custom=0
    for arg in "$@"; do
      case "$arg" in
        --noindex) noindex=1 ;;
        --custom-domains) custom=1 ;;
        *)
          [[ "$arg" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || die "keine gültige Domain: $arg"
          domains+=("$arg")
          ;;
      esac
    done
    [ "${#domains[@]}" -gt 0 ] || die "mindestens eine Domain angeben."
    [ -n "$(container)" ] || die "Proxy läuft nicht, erst: proxy.sh up"
    if [ "$custom" = "1" ]; then
      other="$(find "$sites" -name '*.global' ! -name "$project.global" -printf '%f' -quit)"
      [ -z "$other" ] || die "eigene Adressen der Betriebe nutzt schon ${other%.global}."
    fi

    old="$(mktemp -d)"
    trap 'rm -rf "${old:?}"' EXIT
    find "$sites" -maxdepth 1 \( -name "$project.caddy" -o -name "$project.global" \) -exec cp {} "$old" \;
    rm -f "${sites:?}/${project:?}.global"
    {
      echo "# Erzeugt von infra/proxy/proxy.sh, nicht von Hand ändern."
      echo "${domains[*]} {"
      [ "$noindex" = "0" ] || printf '\theader X-Robots-Tag "noindex, nofollow"\n'
      printf '\timport app %s-web\n}\n' "$project"
      if [ "$custom" = "1" ]; then
        printf '\n# Alle übrigen Namen: nur bestätigte eigene Adressen (on_demand_tls in %s.global).\n' "$project"
        printf 'https:// {\n\ttls {\n\t\ton_demand\n\t}\n\timport app %s-web\n}\n' "$project"
      fi
    } >"$sites/$project.caddy"
    # Zertifikat erst beim ersten Aufruf und nur, wenn die App die Domain als bestätigt meldet (sonst könnte
    # jeder Name ein Zertifikat auslösen).
    [ "$custom" = "0" ] ||
      printf 'on_demand_tls {\n\task http://%s-web:3000/api/tls/ask\n}\n' "$project" >"$sites/$project.global"

    ensure_network "$project"
    connected="$(docker network inspect "$project-proxy" --format '{{range $id, $c := .Containers}}{{$id}} {{end}}')"
    [[ "$connected" == *"$(container)"* ]] || docker network connect "$project-proxy" "$(container)"
    if ! output="$(reload)"; then
      rm -f "${sites:?}/${project:?}.caddy" "${sites:?}/${project:?}.global"
      cp "$old"/* "$sites/" 2>/dev/null || true
      die "Caddy lehnt die Konfiguration ab, alter Stand läuft weiter: $output"
    fi
    write_networks
    echo "$project: ${domains[*]}"
    ;;
  remove)
    project="${1:-}"
    [[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "Aufruf: proxy.sh remove <projekt>"
    [ -f "$sites/$project.caddy" ] || die "Instanz nicht eingetragen: $project"
    rm -f "${sites:?}/${project:?}.caddy" "${sites:?}/${project:?}.global"
    write_networks
    if [ -n "$(container)" ]; then
      output="$(reload)" || die "Caddy lehnt die Konfiguration ab: $output"
      docker network disconnect "$project-proxy" "$(container)" 2>/dev/null || true
    fi
    docker network rm "$project-proxy" >/dev/null 2>&1 ||
      echo "Netz $project-proxy ist noch in Benutzung. Nach dem Abbau der Instanz: docker network rm $project-proxy" >&2
    echo "$project entfernt."
    ;;
  list)
    for name in $(instances); do echo "$name: $(grep -m 1 ' {$' "$sites/$name.caddy" | sed 's/ {$//')"; done
    ;;
  *)
    grep '^#   ' "$0" | cut -c5- >&2
    exit 2
    ;;
esac
