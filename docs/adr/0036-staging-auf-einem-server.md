# 0036 Staging und Produktion auf einem Server

**Status:** angenommen (2026-12-23), umgesetzt in `infra/compose.staging.yaml` ([operations.md](../operations.md#staging))

**Kontext:** Migrationen und neue Stände sollen vor der Produktion auf einem echten Server laufen. Für den Pilot gibt es einen Server (4 vCPU, 8 GB RAM), ein zweiter lohnt noch nicht.

**Entscheidung:**
- **Zweites Compose-Projekt** `malerhub-staging` in eigenem Klon (`/opt/malerhub-staging`): eigene Container, Volumes, Datenbank, Secrets. `compose.staging.yaml` ergänzt `compose.yaml`, damit beide Umgebungen dieselbe Definition nutzen.
- **Ein Caddy** (Produktion) bedient beide Adressen. Staging hängt nur über das Netz `malerhub-staging-edge` daran und erreicht weder App noch Datenbank der Produktion.
- **Nur Demo-Daten**, nie eine Kopie der Produktion. Deshalb keine Backups, keine Betreiber-Oberfläche, keine eigenen Betriebs-Domains.
- **Grenzen:** Speicher und CPU begrenzt, bei Speichermangel beendet der Kernel zuerst Staging. `deploy.sh` lässt nur ein Deployment gleichzeitig zu.
- **Reihenfolge erzwungen:** Sobald `MALERHUB_STAGING_DOMAIN` gesetzt ist, nimmt `deploy.sh` in der Produktion nur Commits an, die dort erfolgreich liefen (`ALLOW_WITHOUT_STAGING=1` für den Notfall).

**Folgen:**
- Fällt der Server aus oder wird er übernommen, trifft das beide Umgebungen. Container trennen schwächer als eigene Server.
- Änderungen an Caddy, Docker oder Betriebssystem lassen sich auf Staging nicht vorab prüfen, nur im Smoke-Test.
- Auf einen eigenen Staging-Server wechseln, wenn ein weiterer Betrieb dazukommt oder Builds die Produktion spürbar bremsen.
