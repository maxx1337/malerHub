# 0008 Self-Hosting bei Hetzner (Docker Compose, Caddy)

**Status:** angenommen (2026-12-13), Umsetzung in Strang 5

**Entscheidung:** Produktion in Deutschland bei Hetzner: Docker Compose, Caddy als Reverse Proxy mit automatischem HTTPS/HSTS, Postgres nicht öffentlich, Firewall nur 80/443 (+ SSH mit Key). Fotos in Hetzner Object Storage (signierte URLs). Backups: WAL-G/pgBackRest + nächtliches `pg_dump` + Snapshots, monatlicher automatisierter Restore-Test.

**Folgen:** Betrieb liegt bei uns (Updates, Backups, Monitoring). Dokumentation in Strang 5.
