# 0036 Unabhängige Instanzen: Staging und Produktion auf einem Server

**Status:** angenommen (2026-12-23), überarbeitet (2026-12-28: eigener Proxy-Stack, eine Definition für alle Instanzen), umgesetzt in `infra/compose.yaml` und `infra/proxy` ([operations.md](../operations.md#weitere-instanzen-staging-demo))

**Kontext:** Migrationen und neue Stände sollen vor der Produktion auf einem echten Server laufen. Für den Pilot gibt es einen Server (4 vCPU, 8 GB RAM), ein zweiter lohnt noch nicht. Der gemeinsame Server soll aber keine Voraussetzung sein: Jede Instanz muss sich einzeln auf einem leeren Host einrichten lassen.

**Entscheidung:**
- **Eine Definition für alle:** Produktion, Staging und weitere Instanzen nutzen dieselbe `compose.yaml` und dasselbe `deploy.sh`. Sie unterscheiden sich nur in ihrer `infra/.env` (Name, Adresse, Grenzen, Backups, Mail). Jede hat einen eigenen Klon, `COMPOSE_PROJECT_NAME`, Secrets, Netze, Volumes und eine eigene Datenbank.
- **Eigener Proxy-Stack** (`infra/proxy`): ein Caddy je Server, unabhängig von den Instanzen. Die Adressen stehen nur dort (`proxy.sh add|remove`). Je Instanz verbindet ihn ein internes Netz mit deren App, Instanzen erreichen einander nicht. Eintragen und Entfernen lädt Caddy ohne Neustart neu.
- **Produktion bleibt streng:** `MALERHUB_ENVIRONMENT=production` verlangt Backups samt Zugangsdaten und lehnt Demo-Daten ab. `check-config.sh` prüft das vor jedem Deployment und in der CI. Dazu kommt wie bisher ein erfolgreicher Restore-Test der letzten 31 Tage.
- **Sonst nur Demo-Daten**, nie eine Kopie der Produktion, deshalb dort ohne Backups.
- **Grenzen** für Speicher und CPU je Instanz. Bei Speichermangel beendet der Kernel zuerst Staging. `deploy.sh` lässt nur ein Deployment gleichzeitig zu.
- **Produktion nur von Hand und nur aus `main`.** Ein Merge allein löst kein Deployment aus. Staging dient der Abnahme, ist aber keine Voraussetzung. `deploy.sh` kennt das Branching-Modell nicht.

**Geplant (eigener PR), Deployment über GitHub Actions:**
- Der Produktionsjob läuft nur bei `workflow_dispatch` auf `refs/heads/main` und liefert genau die Commit-SHA dieses Laufs aus. Ein frei wählbarer Git-Ref wird nicht angeboten.
- Das GitHub Environment `production` ist auf den Branch `main` beschränkt und hält Ziel und Zugangsdaten getrennt von Staging.
- Die CI baut die Images und liefert sie per Digest aus einer privaten Registry. Zugang zum Server: je Instanz ein SSH-Schlüssel, der nur das Deployment starten darf.
- Nach dem ersten Go-live werden Änderungen auf `development` gebündelt und per Release-PR nach `main` übernommen.

**Folgen:**
- Eine Instanz zieht auf einen eigenen Server um, ohne dass sich Skripte ändern: dort Proxy und Klon einrichten.
- Der Proxy ist ein dritter Klon mit eigenen Updates. Fällt er aus, sind alle Instanzen dieses Servers nicht erreichbar.
- Auf dem gemeinsamen Server treffen Ausfall oder Übernahme weiter alle Instanzen. Container trennen schwächer als eigene Server.
- Auf einen eigenen Staging-Server wechseln, wenn ein weiterer Betrieb dazukommt oder Builds die Produktion spürbar bremsen.
