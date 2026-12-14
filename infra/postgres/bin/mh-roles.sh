# shellcheck shell=bash
# Einzige Liste der NOLOGIN-Rollen der App (Migrationen legen sie mit IF NOT EXISTS an).
# Gelesen von mh-db-roles, mh-restore-test und infra/test/smoke.sh. Neue Rolle: nur hier ergänzen.
# shellcheck disable=SC2034
APP_ROLES=(app_user auth_service import_service job_service job_queue operator_service)
