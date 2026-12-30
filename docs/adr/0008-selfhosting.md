# 0008 Self-Hosting in Deutschland (Docker Compose, Caddy)

**Status:** angenommen (2026-12-13), umgesetzt in `server/` ([server.md](../server.md), [ADR 0039](0039-einfacher-server.md)). Am 2026-12-23 anbieterneutral gefasst.

**Entscheidung:** Produktion auf einem eigenen Server in Deutschland: Docker Compose, Caddy als Reverse Proxy mit automatischem HTTPS/HSTS, Postgres nicht öffentlich, Firewall nur 80/443 (+ SSH mit Key). Fotos in einem Volume oder in S3-kompatiblem Object Storage, Abruf nur per signierter URL. Verschlüsselte Backups bei einem anderen Anbieter mit automatischer Probe-Wiederherstellung.

**Hoster und Speicher-Anbieter sind austauschbar.** Im Repo stehen keine Anbieternamen als Voraussetzung, nur Anforderungen:
- Rechenzentrum in Deutschland, AV-Vertrag.
- Server: aktuelles Ubuntu LTS oder Debian, root-Zugriff, Notfall-Konsole. Die Firewall liegt auf dem Server selbst (`server/cloud-init.yaml`), eine Firewall des Hosters ist eine zusätzliche Schicht.
- Object Storage: S3-API mit SigV4, Versionierung, Lifecycle-Regeln, Zugang ohne Recht zum Löschen von Versionen.

**Folgen:** Betrieb liegt bei uns (Updates, Backups, Monitoring), beschrieben in [server.md](../server.md), [operations.md](../operations.md) und [backup.md](../backup.md).
