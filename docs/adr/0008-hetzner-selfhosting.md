# 0008 Self-Hosting bei Hetzner (Docker Compose, Caddy)

**Status:** angenommen (2026-12-13), umgesetzt in `infra/` ([operations.md](../operations.md), [ADR 0018](0018-backups-pgbackrest.md))

**Entscheidung:** Produktion in Deutschland bei Hetzner: Docker Compose, Caddy als Reverse Proxy mit automatischem HTTPS/HSTS, Postgres nicht öffentlich, Firewall nur 80/443 (+ SSH mit Key). Fotos in einem Volume oder in Hetzner Object Storage, Abruf nur per signierter URL. Backups: pgBackRest + nächtliches `pg_dump` + Snapshots, monatlicher automatisierter Restore-Test.

**Folgen:** Betrieb liegt bei uns (Updates, Backups, Monitoring), beschrieben in [operations.md](../operations.md) und [backup.md](../backup.md).
