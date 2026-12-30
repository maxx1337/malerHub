#!/usr/bin/env bash
# Verschlüsseltes Backup der Datenbank einer Instanz mit restic: stündlich, dazu wöchentlich eine Probe-Wiederherstellung.
# Läuft im Container "backup" (compose.yaml). Zurückspielen nur über "malerhub restore", es hält vorher die App an.
# Fotos sind bewusst nicht enthalten (docs/backup.md).
set -euo pipefail
export RESTIC_CACHE_DIR=/tmp/restic
ROLES="app_user auth_service import_service job_service job_queue operator_service app_login"
LOCAL=/local # Volume auf demselben Server, gilt nicht als Backup

ping() { [ -z "$PING_URL" ] || wget -q -T 10 -O /dev/null "$PING_URL$1" || true; }
# Adressen mit "?" (Uptime Kuma) verstehen kein /fail: nicht aufrufen, das Ausbleiben löst den Alarm aus.
ping_fail() { [[ "$PING_URL" == *\?* ]] || ping /fail; }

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
  drop_databases malerhub_restore || true
  if [ "$tenants" = 0 ]; then
    if [ "$(restic snapshots --host "$BACKUP_HOST" --tag db --json | jq length)" != 0 ]; then
      echo "Die Datenbank ist leer, im Speicher liegen aber Backups. Zurückspielen: malerhub restore"
      return 1
    fi
    echo "Noch kein Betrieb angelegt, nichts zu sichern."
  else
    drop_databases malerhub_before || true
    # Unkomprimiert, damit restic nur Änderungen speichert (es komprimiert selbst).
    restic backup -q --retry-lock 5m --host "$BACKUP_HOST" --tag db --stdin-filename malerhub.dump \
      --stdin-from-command -- pg_dump -Fc -Z0
    restic forget -q --retry-lock 5m --host "$BACKUP_HOST" --group-by tags --keep-within 48h --keep-within-daily 30d \
      --prune --max-unused 0 # gelöschte Daten ganz entfernen, sonst bleiben bis zu 5 % liegen (Löschfrist)
    echo "Backup fertig: $(date "+%d.%m.%Y %H:%M %Z")"
  fi
  if [ "$RESTIC_REPOSITORY" = "$LOCAL" ]; then
    echo "ACHTUNG: Es liegt nur auf diesem Server. BACKUP_REPOSITORY in der .env eintragen."
  else
    touch /tmp/last-backup # Healthcheck
  fi
}

# Vollständige ID eines Backups dieser Instanz. Bei einer ausdrücklichen ID beachtet restic selbst weder Host noch Tag:
# Am gemeinsamen Speicher käme sonst auch das Backup einer anderen Instanz.
snapshot_id() { # snapshot_id <id|latest>
  local filter=() ids
  if [ "$1" = latest ]; then filter=(--latest 1); fi
  ids="$(timeout 60 restic snapshots --host "$BACKUP_HOST" --tag db "${filter[@]}" --json |
    jq -r --arg id "${1#latest}" '.[].id | select(startswith($id))')" || return 1
  if ! [[ "$1" =~ ^(latest|[0-9a-f]+)$ && "$ids" =~ ^[0-9a-f]{64}$ ]]; then
    echo "Das Backup $1 gibt es für $BACKUP_HOST nicht, oder die ID ist nicht eindeutig." >&2
    return 1
  fi
  echo "$ids"
}
fetch() { # fetch <id|latest>
  local id
  id="$(snapshot_id "$1")" || return 1
  restic dump "$id" /malerhub.dump
}

# Spielt das neueste Backup in eine Wegwerf-Datenbank in diesem Container ein und vergleicht Tabellen und Policies.
test_restore() {
  local dir=/var/lib/postgresql/restore-test ok=0 restored live
  local count="SELECT (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity) || ' Tabellen, '
    || (SELECT count(*) FROM pg_policies) || ' Zugriffsregeln'"
  local target=(env -u PGPASSWORD PGHOST=/tmp PGDATABASE=postgres)
  if [ "$(restic snapshots --host "$BACKUP_HOST" --tag db --json | jq length)" = 0 ]; then
    echo "Noch kein Backup vorhanden, nichts zu proben."
    return 0
  fi
  # Auch nach einem Abbruch: Wegwerf-Datenbank beenden, Daten löschen.
  trap 'gosu postgres pg_ctl -D '"$dir"' -m immediate stop >/dev/null 2>&1; rm -rf '"$dir" EXIT
  rm -rf "$dir"
  install -d -o postgres -g postgres "$dir"
  gosu postgres initdb -D "$dir" -A trust >/dev/null 2>&1
  gosu postgres pg_ctl -D "$dir" -w -o "-c listen_addresses='' -k /tmp" start >/dev/null 8>&- # ohne die Sperre von unten
  # Rollen ohne Rechte genügen zum Einspielen der Policies und GRANTs.
  for role in $ROLES; do "${target[@]}" psql -qc "CREATE ROLE $role"; done
  if fetch latest | "${target[@]}" pg_restore --exit-on-error -d postgres; then ok=1; fi
  restored="$("${target[@]}" psql -Atc "$count")"
  live="$(psql -Atc "$count")"
  if [ "$ok" != 1 ] || [ "$restored" != "$live" ]; then
    echo "PROBE-WIEDERHERSTELLUNG GESCHEITERT ($restored statt $live)"
    return 1
  fi
  echo "$RESTIC_REPOSITORY" >"$LOCAL/last-test"
  echo "Probe-Wiederherstellung erfolgreich: $restored."
}

# Übrig nach einem abgebrochenen Zurückspielen. Enthält Personendaten und darf nicht liegen bleiben.
drop_databases() { # drop_databases <name …>
  local name
  for name in "$@"; do
    psql -d postgres -v ON_ERROR_STOP=1 -qc "SET client_min_messages = warning" -c "DROP DATABASE IF EXISTS $name WITH (FORCE)" || return 1
  done
}

# Spielt das Backup daneben ein und tauscht dann beide Datenbanken in einer Transaktion. Scheitert vorher etwas oder
# startet der Server neu, heißt die bisherige weiter malerhub. Gelöscht wird sie erst, wenn die neue antwortet.
restore() {
  local dump=/tmp/restore.dump tenants
  drop_databases malerhub_restore # zuerst: Der Platz wird gleich gebraucht
  fetch "$1" >"$dump"
  pg_restore --list "$dump" >/dev/null
  # Neuer Server: Rollen, auf die sich die Rechte im Backup beziehen. setup richtet sie danach fertig ein.
  for role in $ROLES; do
    [ -n "$(psql -d postgres -Atc "SELECT 1 FROM pg_roles WHERE rolname = '$role'")" ] ||
      psql -d postgres -qc "CREATE ROLE $role"
  done
  [ -n "$(psql -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = 'malerhub'")" ] || createdb malerhub
  drop_databases malerhub_before
  createdb malerhub_restore
  pg_restore --exit-on-error -d malerhub_restore "$dump"
  rm "$dump"
  tenants="$(psql -d malerhub_restore -Atc 'SELECT count(*) FROM tenants')"
  [ "$tenants" -gt 0 ] || { echo "Das Backup enthält keinen Betrieb."; return 1; }
  psql -d postgres -q -v ON_ERROR_STOP=1 --single-transaction \
    -c "SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE datname IN ('malerhub', 'malerhub_restore')" \
    -c "ALTER DATABASE malerhub RENAME TO malerhub_before" \
    -c "ALTER DATABASE malerhub_restore RENAME TO malerhub" >/dev/null
  # Ab hier ist getauscht. Ein Fehler darf nicht mehr als "unverändert" gelten, das Löschen holt das nächste Backup nach.
  if [ "$(psql -d malerhub -Atc 'SELECT count(*) FROM tenants')" != "$tenants" ] || ! drop_databases malerhub_before; then
    echo "ACHTUNG: Die bisherige Datenbank liegt noch als malerhub_before daneben. Das nächste Backup löscht sie."
  fi
  echo "Wiederhergestellt."
}

loop() {
  local wait_s
  while true; do
    # Eigene Prozesse: In einer if-Bedingung gilt "set -e" sonst nicht, und ein Fehler sähe wie ein Erfolg aus.
    if bash "$0" now && { recently_tested || bash "$0" test; }; then
      # Ohne externen Speicher gelingt das Backup, ein Alarm muss trotzdem kommen (Hinweis dazu: backup_now).
      if [ "$RESTIC_REPOSITORY" != "$LOCAL" ] && disk_ok && reboot_ok; then ping ""; else ping_fail; fi
      wait_s=3600
    else
      ping_fail
      wait_s=300
    fi
    sleep "$wait_s" &
    wait $!
  done
}
disk_ok() { # Platte des Servers: Läuft sie voll, steht auch die Datenbank.
  local used
  used="$(df -P "$LOCAL" | awk 'NR == 2 { print $5 + 0 }')"
  [ "$used" -lt "${DISK_LIMIT:-80}" ] || { echo "PLATTE ZU $used % VOLL. Das Backup selbst ist gelungen."; return 1; }
}
# Von "malerhub reboot-if-needed": Nach einem Neustart käme der Server nicht von selbst wieder.
reboot_ok() {
  [ -e "$LOCAL/reboot-problem" ] || return 0
  echo "NEUSTART NICHT MÖGLICH: $(cat "$LOCAL/reboot-problem") Das Backup selbst ist gelungen."
  return 1
}
# Gilt nur für denselben Speicher: Nach einem Wechsel wird sofort neu geprobt.
recently_tested() {
  [ -n "$(find "$LOCAL/last-test" -mtime -7 2>/dev/null)" ] && [ "$(cat "$LOCAL/last-test")" = "$RESTIC_REPOSITORY" ]
}

command="${1:-loop}"
# Immer nur ein Lauf gleichzeitig, auch über Container hinweg (gemeinsames Volume). Legen zwei erste Läufe den
# Speicher gleichzeitig an, ist er unbrauchbar.
if [ "$command" != loop ]; then
  exec 8>"$LOCAL/.lock"
  # Höchstens 15 Minuten warten (flock in Alpine kennt kein Zeitlimit).
  for ((i = 0; i < 900; i++)); do if flock -n 8; then break; fi; sleep 1; done
  flock -n 8 || { echo "Ein anderer Backup-Lauf blockiert seit 15 Minuten."; exit 1; }
fi
case "$command" in
  loop) loop ;;
  now) backup_now ;;
  test) test_restore ;;
  latest) timeout 60 restic snapshots --host "$BACKUP_HOST" --tag db --latest 1 --json | jq -r '.[-1].short_id // empty' ;;
  list) timeout 60 restic snapshots --host "$BACKUP_HOST" --tag db ;;
  restore) restore "${2:-latest}" ;;
  *) echo "Aufruf: backup.sh [now|test|list|latest|restore [id]]" >&2; exit 2 ;;
esac
