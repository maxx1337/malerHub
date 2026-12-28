# 0036 Unabhängige Instanzen: Staging und Produktion auf einem Server

**Status:** angenommen (2026-12-23), überarbeitet (2026-12-28: eigener Proxy-Stack, eine Definition für alle Instanzen), umgesetzt in `infra/compose.yaml` und `infra/proxy` ([operations.md](../operations.md#weitere-instanzen-staging-demo))

**Kontext:** Migrationen und neue Stände sollen vor der Produktion auf einem echten Server laufen. Für den Pilot gibt es einen Server (4 vCPU, 8 GB RAM), ein zweiter lohnt noch nicht. Der gemeinsame Server soll aber keine Voraussetzung sein: Jede Instanz muss sich einzeln auf einem leeren Host einrichten lassen.

**Entscheidung:**
- **Eine Definition für alle:** Produktion, Staging und weitere Instanzen nutzen dieselbe `compose.yaml` und dasselbe `deploy.sh`. Sie unterscheiden sich nur in ihrer `infra/.env` (Name, Adresse, Grenzen, Backups, Mail). Jede hat einen eigenen Klon, `COMPOSE_PROJECT_NAME`, Secrets, Netze, Volumes und eine eigene Datenbank.
- **Eigener Proxy-Stack** (`infra/proxy`): ein Caddy je Server, unabhängig von den Instanzen. Die Adressen stehen nur dort (`proxy.sh add|remove`). Je Instanz verbindet ihn ein internes Netz mit deren App, Instanzen erreichen einander nicht. Eintragen und Entfernen lädt Caddy ohne Neustart neu.
- **Produktion bleibt streng:** `MALERHUB_ENVIRONMENT=production` verlangt Backups samt Zugangsdaten und lehnt Demo-Daten ab. `check-config.sh` prüft das vor jedem Deployment und in der CI. Dazu kommt wie bisher ein erfolgreicher Restore-Test der letzten 31 Tage.
- **Sonst nur Demo-Daten**, nie eine Kopie der Produktion, deshalb dort ohne Backups.
- **Grenzen** für Speicher und CPU je Instanz. Bei Speichermangel beendet der Kernel zuerst Staging. `deploy.sh` lässt nur ein Deployment gleichzeitig zu.
- **Reihenfolge (Übergang):** Staging trägt erfolgreiche Commits in eine Datei ein (`RELEASE_LOG_FILE`), die Produktion nimmt nur diese an (`RELEASE_GATE_FILE`). Beides ist optional und geht nur auf einem gemeinsamen Server.

**Geplant (eigener PR):** Die CI baut die Images einmal, legt sie in einer privaten Registry ab und liefert sie per Digest zuerst auf Staging, nach manueller Freigabe unverändert in die Produktion. GitHub Environments trennen Ziele und Zugangsdaten. Zugang zum Server: je Instanz ein SSH-Schlüssel, der nur das Deployment starten darf. Danach entfallen die beiden `RELEASE_*`-Variablen.

**Folgen:**
- Eine Instanz zieht auf einen eigenen Server um, ohne dass sich Skripte ändern: dort Proxy und Klon einrichten.
- Der Proxy ist ein dritter Klon mit eigenen Updates. Fällt er aus, sind alle Instanzen dieses Servers nicht erreichbar.
- Auf dem gemeinsamen Server treffen Ausfall oder Übernahme weiter alle Instanzen. Container trennen schwächer als eigene Server.
- Auf einen eigenen Staging-Server wechseln, wenn ein weiterer Betrieb dazukommt oder Builds die Produktion spürbar bremsen.
