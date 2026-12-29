# 0041 Eine Compose-Datei je Instanz, Caddy als eigener Stack

**Status:** angenommen (2026-12-29), umgesetzt in `server/` ([server.md](../server.md)). Ersetzt aus [0039](0039-einfacher-server.md) den gemeinsamen Stack und den Ablauf mit `update` und `release`. Backup, Startvorbereitung, Abstriche und Verschlüsselung daraus gelten weiter. In Erprobung, `infra/` bleibt bis dahin unverändert.

**Kontext:** In 0039 standen Produktion und Staging in einer Compose-Datei und einer `.env`. Jeder Stand enthielt damit beide Umgebungen, eine dritte (etwa je Branch) war nicht vorgesehen, und ohne den Befehl `malerhub` ließ sich nichts starten. Gewünscht ist das Übliche: Compose-Datei, `.env`, `docker compose up -d`, gleich für welche Umgebung und welchen Stand. Das Repo wird privat, der Bau von Images auf Rechnern von GitHub kostet dann zu viele CI-Minuten.

**Entscheidung:**
- **Ein Ordner je Instanz** unter `/srv/malerhub` mit `compose.yaml` und `.env`. Die Dateien sind überall gleich, nur die `.env` unterscheidet Produktion, Staging und Branches. Der Ordnername ist der Projektname, also sind Netze, Volumes und Passwörter von selbst getrennt.
- **Caddy ist ein eigener Stack** (`server/proxy`), einmal je Server. Er liest die Adressen aus Labels der Instanzen (Erweiterung `caddy-docker-proxy`, mit der jeweils neuesten Version von Caddy selbst gebaut, weil das fertige Image Monate hinterherhängt), eine neue Instanz braucht dort keine Änderung. Gemeinsame Regeln stehen im `Caddyfile`, damit eine Instanz sie nicht vergessen kann.
- **Zugriff auf Docker nur über einen Filter** (`socket-proxy`): Caddy darf Container und Netze auflisten, aber keine Umgebungsvariablen lesen und nichts starten. Der Zugriff auf den Docker-Socket selbst käme Root-Rechten gleich.
- **Zwei Proxy-Netze**, `proxy-production` und `proxy-staging`. Testinstanzen erreichen die App der Produktion nicht an Caddy vorbei.
- **Der Stand steht in der `.env`** (`MALERHUB_VERSION`), als Commit oder Branch. Wer selbst bauen will, nimmt `compose.build.yaml` dazu.
- **Images liegen nur auf dem Server**, der sie auch baut (`malerhub build`). Keine Ablage bei GitHub: kein Zugangstoken dafür, keine Bauzeit in CI, und niemand kann dort ein ungeprüftes Image ablegen.
- **`malerhub deploy` für die Produktion**, weil `docker compose up -d` allein bei einer gescheiterten Migration die App stehen lässt. Der Befehl prüft `main` und CI, sichert, passt die Datenbank an, startet und kehrt bei einem Fehler zum alten Stand zurück. Freigeben und Zurücknehmen sind derselbe Befehl mit einem anderen Stand. Proxy und Befehl wechseln nur zusammen mit der Produktion ihren Stand.

**Später: eigener GitHub-Runner auf dem App-Server.** Er ruft nur `malerhub deploy staging main` auf, sonst ändert sich nichts. Vorher zu klären:
- Wer einen Workflow auf diesem Runner ausführen darf, hat praktisch Root-Rechte auf dem Server mit den echten Daten. Deshalb erst, wenn das Repo privat ist, nie für Pull Requests, nur für einen Workflow auf `main`, und als eigener Benutzer, der per `sudo` genau diesen einen Befehl darf (nicht Mitglied der Gruppe `docker`).
- `main` muss dann geschützt sein. Im privaten Repo geht das bei GitHub nur mit einem bezahlten Tarif.
- Der Bau nutzt Prozessor und Speicher der Produktion mit. Die Grenzen in `compose.yaml` gelten dafür nicht.
- Die Tests sollen dort nicht laufen: `server/test.sh` löscht Images und Volumes. Dafür wäre ein zweiter, kleiner Server besser.

**Verworfen:**
- *Traefik:* kann dasselbe, für eigene Adressen der Betriebe fehlt aber die Rückfrage bei der App vor dem Ausstellen eines Zertifikats ([0022](0022-eigene-domains.md)).
- *Caddy ohne Zugriff auf Docker* (feste Netz-Namen je Adresse): im Versuch gelaufen, braucht aber eigene Regeln für die Freigabe von Zertifikaten und ist weniger geläufig als Labels.
- *Images in der GitHub-Ablage:* siehe oben. Lässt sich später ergänzen, der Name des Images steht nur in `compose.yaml`.

**Folgen:**
- Auf einem Server darf es nur eine Produktion geben, weil alle eigenen Adressen der Betriebe zu ihr führen. `malerhub new` achtet darauf.
- Der Zugang zum privaten Repo liegt auf dem Server (Token, nur lesen).
- Jede Adresse darf nur in einer Instanz stehen, sonst verteilt Caddy die Besucher. `malerhub` prüft das, `docker compose up -d` allein nicht.
- Zwei weitere fremde Bausteine (`caddy-docker-proxy`, `socket-proxy`). Die Version der Erweiterung steht fest in `server/proxy/Dockerfile` und wird von Hand angehoben.
