# 0027 Monitoring mit Uptime Kuma und ntfy auf eigenem Server

**Status:** angenommen (2026-12-16), umgesetzt in `infra/monitoring/` ([operations.md](../operations.md#monitoring-server-einrichten)). Server bestellen steht aus.

**Kontext:** Die App meldet Job-Läufe per Push-URL (`JOB_PING_URLS`) und Fehler per `ALERT_WEBHOOK_URL` (A6, PR #24). Es fehlt die Gegenstelle: etwas, das `/api/health` prüft, das Ausbleiben von Pings bemerkt und Alarme aufs Handy bringt. Externe SaaS-Monitore kämen mit Kosten, AV-Vertrag und oft Sitz außerhalb der EU.

**Entscheidung:**
- **Eigener kleiner Cloud-Server** in Deutschland, getrennt vom App-Server (fällt der App-Server aus, kommt der Alarm trotzdem). Firewall nur 80/443 und SSH mit Schlüssel von Admin-IPs.
- **Uptime Kuma 2.x** (`louislam/uptime-kuma:2.5.13-slim-rootless`, Digest fest): HTTP-Monitor auf `/api/health`, ein Push-Monitor je pg-boss-Queue. 2.x statt 1.x, weil die letzte 1.x-Version (1.23.17) über ein Jahr alt ist und 2.x aktiv gepflegt wird (2.5.13 vom 2026-12-01); Variante `slim` (ohne eingebautes MariaDB/Chromium, SQLite reicht) und `rootless` (läuft nicht als root). Keine 3.0-Beta.
- **ntfy** (`binwiederhier/ntfy`, Digest fest) auf demselben Server: nimmt den Klartext-POST von `ALERT_WEBHOOK_URL` an (Backup- und Job-Alarme) und ist Benachrichtigungsweg von Uptime Kuma. Zugriff nur mit Konto/Token (`deny-all`), keine Registrierung. Mail (SMTP des Betreibers) als Alternative.
- **Caddy** davor wie im App-Stack: automatisches HTTPS, HSTS ohne `preload`, keine Zugriffslogs. Kuma und ntfy ohne veröffentlichte Ports, alle Container `no-new-privileges`, `cap_drop: ALL`, Dateisystem schreibgeschützt bis auf das Daten-Volume.
- **Backup** per Skript (`backup.sh`): Dienste kurz stoppen, SQLite-Volumes als `tar.gz` lokal, 14 Tage. Kein zusätzlicher Speicherdienst; die Daten lassen sich notfalls neu einrichten.

**Folgen:**
- Auf demselben Server läuft Tang für die Freigabe des verschlüsselten Speichers ([ADR 0037](0037-speicher-verschluesseln.md)). Deshalb gehört er zu einem anderen Hoster als der App-Server.
- Ein Server mehr zu pflegen (Updates, Image-Digests per PR). Kosten: kleinster Cloud-Typ.
- Fällt der Monitoring-Server aus, bleibt jeder Alarm aus: wöchentlicher Blick auf die Oberfläche und Statusmails des Hosters.
- Sofortige iPhone-Benachrichtigungen über ntfy brauchen die Weiterleitung über ntfy.sh (nur Topic-Hash und Nachrichten-ID); nur nach Rückfrage, sonst Mail.
- Keine Personendaten in Monitoren und Alarmen (nur Job-Namen, Zeitpunkte, Anzahlen).
