# syntax=docker/dockerfile:1
# Postgres für Produktion: offizielles Image + pgBackRest (aus dem signierten PGDG-Repo),
# age (Verschlüsselung der pg_dump-Dateien) und rclone (Upload an den zweiten Ort).
# Dieselbe Version wie im CI-Job "postgres" (siehe .github/workflows/ci.yml).
FROM postgres:17-bookworm

RUN apt-get update \
 && apt-get install -y --no-install-recommends pgbackrest age rclone jq ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && install -d -o postgres -g postgres -m 0750 /var/spool/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest

COPY --chmod=0755 bin/ /usr/local/bin/
COPY --chmod=0755 initdb/ /docker-entrypoint-initdb.d/
