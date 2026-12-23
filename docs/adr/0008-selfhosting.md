# 0008 Self-Hosting in Deutschland (Docker Compose, Caddy)

**Status:** angenommen (2026-12-13), umgesetzt in `infra/` ([operations.md](../operations.md), [ADR 0018](0018-backups-pgbackrest.md)). Am 2026-12-23 anbieterneutral gefasst.

**Entscheidung:** Produktion auf einem eigenen Server in Deutschland: Docker Compose, Caddy als Reverse Proxy mit automatischem HTTPS/HSTS, Postgres nicht öffentlich, Firewall nur 80/443 (+ SSH mit Key). Fotos in einem Volume oder in S3-kompatiblem Object Storage, Abruf nur per signierter URL. Backups: pgBackRest + nächtliches `pg_dump` + Snapshots, monatlicher automatisierter Restore-Test.

**Hoster und Speicher-Anbieter sind austauschbar.** Im Repo stehen keine Anbieternamen als Voraussetzung, nur Anforderungen:
- Rechenzentrum in Deutschland, AV-Vertrag.
- Server: aktuelles Ubuntu LTS oder Debian, root-Zugriff, Notfall-Konsole. Die Firewall liegt auf dem Server selbst (`infra/server/setup.sh`), eine Firewall des Hosters ist eine zusätzliche Schicht.
- Object Storage: S3-API mit SigV4, Object Lock (Compliance), Lifecycle-Regeln.

**Folgen:** Betrieb liegt bei uns (Updates, Backups, Monitoring), beschrieben in [operations.md](../operations.md) und [backup.md](../backup.md).
