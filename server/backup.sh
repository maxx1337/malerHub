#!/usr/bin/env bash
# Verschlüsseltes Backup der Produktions-Datenbank mit restic: stündlich, dazu wöchentlich eine Probe-Wiederherstellung.
# Läuft im Container "backup". Bedienung über ./malerhub backup | backups | zurueck.
# Fotos sind bewusst nicht enthalten (docs/backup.md).
set -euo pipefail
export RESTIC_CACHE_DIR=/tmp/restic
ROLES="app_user auth_service import_service job_service job_queue operator_service app_login"
LOCAL=/local # Volume auf demselben Server, gilt nicht als Backup

ping() { [ -z "$PING_URL" ] || wget -q -T 10 -O /dev/null "$PING_URL$1" || true; }

backup_now() {
  # 10 = Speicher erreichbar, aber noch leer. Alles andere ist ein Fehler (Zugang, Adresse, Netz).
  local rc=0
  timeout 60 restic cat config >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0) ;;
    10) restic init -q ;;
    *) echo "Backup-Speicher nicht erreichbar (Adresse, Zugang oder Passwort prüfen)."; return 1 ;;
  esac
  restic unlock -q 2>/dev/null || true # nur verwaiste Sperren (älter als 30 min)

  # Nach einem Serververlust nie eine leere Datenbank als neuestes Backup ablegen.
  local tenants
  tenants="$(psql -Atc 'SELECT count(*) FROM tenants' 2>/dev/null)" || { echo "Datenbank nicht lesbar."; return 1; }
  if [ "$tenants" = 0 ]; then
    if [ "$(restic snapshots --tag db --json | jq length)" != 0 ]; then
      echo "Die Datenbank ist leer, im Speicher liegen aber Backups. Zurückspielen: ./malerhub zurueck"
      return 1
    fi
    echo "Noch kein Betrieb angelegt, nichts zu sichern."
  else
    # Unkomprimiert, damit restic nur Änderungen speichert (es komprimiert selbst).
    restic backup -q --retry-lock 5m --host malerhub --tag db --stdin-filename malerhub.dump \
      --stdin-from-command -- pg_dump -Fc -Z0
    restic forget -q --retry-lock 5m --host malerhub --group-by tags --keep-within 48h --keep-within-daily 30d --prune
    echo "Backup fertig: $(date -u +%FT%TZ)"
  fi
  if [ "$RESTIC_REPOSITORY" = "$LOCAL" ]; then
    echo "ACHTUNG: Es liegt nur auf diesem Server. BACKUP_REPOSITORY in der .env eintragen."
  else
    touch /tmp/last-backup # Healthcheck
  fi
}

fetch() { restic dump --host malerhub --tag db "$1" /malerhub.dump; }

# Spielt das neueste Backup in eine Wegwerf-Datenbank in diesem Container ein und vergleicht Tabellen und Policies.
test_restore() {
  local dir=/var/lib/postgresql/restore-test ok=0 restored live
  local count="SELECT (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity) || ' Tabellen, '
    || (SELECT count(*) FROM pg_policies) || ' Zugriffsregeln'"
  local target=(env -u PGPASSWORD PGHOST=/tmp PGDATABASE=postgres)
  if [ "$(restic snapshots --tag db --json | jq length)" = 0 ]; then
    echo "Noch kein Backup vorhanden, nichts zu proben."
    return 0
  fi
  rm -rf "$dir"
  install -d -o postgres -g postgres "$dir"
  gosu postgres initdb -D "$dir" -A trust >/dev/null 2>&1
  gosu postgres pg_ctl -D "$dir" -w -o "-c listen_addresses='' -k /tmp" start >/dev/null
  # Rollen ohne Rechte genügen zum Einspielen der Policies und GRANTs.
  for role in $ROLES; do "${target[@]}" psql -qc "CREATE ROLE $role"; done
  if fetch latest | "${target[@]}" pg_restore --exit-on-error -d postgres; then ok=1; fi
  restored="$("${target[@]}" psql -Atc "$count")"
  live="$(psql -Atc "$count")"
  gosu postgres pg_ctl -D "$dir" -m immediate stop >/dev/null
  rm -rf "$dir"
  if [ "$ok" != 1 ] || [ "$restored" != "$live" ]; then
    echo "PROBE-WIEDERHERSTELLUNG GESCHEITERT ($restored statt $live)"
    return 1
  fi
  touch "$LOCAL/last-test"
  echo "Probe-Wiederherstellung erfolgreich: $restored."
}

# Ersetzt die Datenbank erst, wenn das Backup vollständig eingespielt ist. Ein Abbruch lässt die alte stehen.
restore() {
  local dump=/tmp/restore.dump
  fetch "$1" >"$dump"
  pg_restore --list "$dump" >/dev/null
  # Neuer Server: Rollen, auf die sich die Rechte im Backup beziehen. setup richtet sie danach fertig ein.
  for role in $ROLES; do
    [ -n "$(psql -d postgres -Atc "SELECT 1 FROM pg_roles WHERE rolname = '$role'")" ] ||
      psql -d postgres -qc "CREATE ROLE $role"
  done
  psql -d postgres -qc "SET client_min_messages = warning" -c "DROP DATABASE IF EXISTS malerhub_restore WITH (FORCE)"
  createdb malerhub_restore
  pg_restore --exit-on-error -d malerhub_restore "$dump"
  dropdb --if-exists --force malerhub
  psql -d postgres -qc "ALTER DATABASE malerhub_restore RENAME TO malerhub"
  rm "$dump"
  echo "Wiederhergestellt."
}

loop() {
  local wait_s
  while true; do
    # Eigene Prozesse: In einer if-Bedingung gilt "set -e" sonst nicht, und ein Fehler sähe wie ein Erfolg aus.
    if bash "$0" now && [ "$RESTIC_REPOSITORY" != "$LOCAL" ] && { recently_tested || bash "$0" test; }; then
      ping ""
      wait_s=3600
    else
      ping /fail
      wait_s=300
    fi
    sleep "$wait_s" &
    wait $!
  done
}
recently_tested() { [ -n "$(find "$LOCAL/last-test" -mtime -7 2>/dev/null)" ]; }

command="${1:-loop}"
# Immer nur ein Lauf gleichzeitig, auch über Container hinweg (gemeinsames Volume). Legen zwei erste Läufe den
# Speicher gleichzeitig an, ist er unbrauchbar.
if [ "$command" != loop ]; then
  exec 8>"$LOCAL/.lock"
  flock 8
fi
case "$command" in
  loop) loop ;;
  now) backup_now ;;
  test) test_restore ;;
  list) timeout 60 restic snapshots --tag db ;;
  restore) restore "${2:-latest}" ;;
  *) echo "Aufruf: backup.sh [now|test|list|restore [id]]" >&2; exit 2 ;;
esac
