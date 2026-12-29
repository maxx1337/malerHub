# Server installieren

Vom leeren Server zum fertigen Grundsystem: sauberes Ubuntu, nötige Werkzeuge, abgesichert und ganz verschlüsselt. MalerHub läuft danach noch nicht, das kommt im zweiten Teil: [server.md](server.md#malerhub-installieren).

> **Stand:** in Erprobung, auf einem echten Server noch nicht gelaufen. Zunächst nur mit Demo-Daten.

Gebraucht werden zwei Server: der **App-Server** für MalerHub und ein kleiner **Tang-Server**, der ihm beim Start den Schlüssel für die Platte freigibt. Er darf andere Aufgaben haben.

## 1. App-Server mit sauberem Ubuntu bestellen

- Standort Deutschland, neuestes Ubuntu LTS als Image des Hosters, **x86**, 4 vCPU und 8 GB RAM (er baut die App selbst). Einen vorhandenen Server vorher im Kundenbereich neu mit Ubuntu installieren lassen, dabei gehen alle Daten darauf verloren.
- Der Hoster muss eine Web-Konsole (VNC, KVM) bieten, für das Notfall-Passwort.
- AV-Vertrag abschließen, Konto mit 2FA schützen, Snapshots und Zusatz-Backups abschalten, soweit es geht.
- Den eigenen SSH-Schlüssel auswählen. Pflicht, die Anmeldung mit Passwort wird abgeschaltet.
- Gibt es ein Feld „Cloud-init“ oder „User data“, den Inhalt von [`server/cloud-init.yaml`](../server/cloud-init.yaml) einfügen. Fehlt es (z. B. OVH VPS), geht es unten mit einem Befehl weiter.
- Hat der Hoster eine Firewall, dort zusätzlich nur 22, 80 und 443 öffnen, für IPv4 und IPv6. SSH am besten nur für die eigene Adresse, falls sie fest ist.

`cloud-init.yaml` installiert alles Nötige: Docker, Git, fail2ban, Firewall, automatische Sicherheitsupdates, SSH nur mit Schlüssel, Auslagerungsdatei, kurze Aufbewahrung der Protokolle. Der Code von MalerHub kommt danach von Hand, weil das Repo privat ist.

Anmelden (`ssh root@<adresse>`, bei anderem Benutzer danach `sudo -i`) und warten, bis alles fertig ist:

```bash
cloud-init status --wait
```

**Code holen,** in jedem Fall, als root (`sudo -i`). Dazu bei GitHub unter „Settings“, „Developer settings“, „Fine-grained tokens“ ein Token anlegen: nur dieses eine Repo, Rechte „Contents: read“ und „Actions: read“ (damit prüft der Server die CI). Dann:

```bash
git clone -c credential.helper=store https://github.com/maxx1337/malerhub.git /opt/malerhub
```

Git fragt nach Benutzer (GitHub-Name) und Passwort (**das Token**, nicht das Kennwort) und merkt sich beides in `/root/.git-credentials`, nur für root lesbar. Läuft das Token ab, scheitert `malerhub deploy` mit einem Hinweis: neues anlegen, die Datei löschen, `git -C /opt/malerhub fetch` aufrufen und neu eingeben. Solange der Ordner `server/` noch nicht auf `main` ist, beim Klonen `-b <branch>` ergänzen.

**Ohne Cloud-init-Feld** danach:

```bash
/opt/malerhub/server/setup-host.sh
```

Das Skript wendet `cloud-init.yaml` an. Es bricht ab, wenn kein SSH-Schlüssel hinterlegt ist, weil die Anmeldung mit Passwort danach nicht mehr geht.

### Besonderheiten bei OVH (VPS)

Aus der Dokumentation und Schnittstelle von OVH, Stand Dezember 2026, noch nicht auf einem echten VPS bestätigt.

- **Standort:** Er lässt sich später nicht ändern, auch nicht durch eine Neuinstallation. „Region“ im Kundenbereich muss Deutschland (Limburg) zeigen.
- **Neuinstallation:** Ubuntu 26.04 und den SSH-Schlüssel wählen. Der Benutzer heißt `ubuntu`, danach `sudo -i`. Ein Cloud-init-Feld gibt es nicht, also `setup-host.sh`.
- **Backup von OVH:** Ein wöchentliches ist im Preis enthalten, eine Abschaltung ist nicht dokumentiert. Deshalb erst verschlüsseln, dann Daten einspielen. Ältere Stände sind unverschlüsselt.
- **Firewall von OVH („Edge Network Firewall“):** Ohne eigene Regeln stört sie nicht. Wer dort alles andere sperrt, braucht davor die Regel „TCP ESTABLISHED erlauben“, sonst kommt die Antwort des Tang-Servers nicht an.
- **Web-Konsole:** Tab „KVM Console“. Die Belegung kann amerikanisch oder französisch sein. Das Notfall-Passwort besteht nur aus Buchstaben, die überall gleich liegen.

## 2. Tang-Server vorbereiten

Einmalig, auf dem anderen Server mit Ubuntu oder Debian, als root. Läuft dort schon ein Tang, nur die Adresse des App-Servers in der Firewall freigeben und den Fingerabdruck mit `tang-show-keys <port>` anzeigen.

```bash
mkdir -p /etc/systemd/system/tangd.socket.d
printf '[Socket]\nListenStream=\nListenStream=7500\n' >/etc/systemd/system/tangd.socket.d/port.conf
apt update && apt install -y tang jose curl
systemctl enable --now tangd.socket
curl -sf -o /dev/null http://127.0.0.1:7500/adv && tang-show-keys 7500   # zeigt den Fingerabdruck
```

Port 7500 darf **nur** für die IPv4-Adresse des App-Servers offen sein: Wer sonst an den Port kommt und eine Kopie der Platte hat, kann sie öffnen. Hat der Server noch keine Firewall:

```bash
apt install -y ufw
ufw allow OpenSSH      # vor dem Einschalten, sonst sperrst du dich aus. Ebenso alle anderen Ports, die der Server braucht
ufw allow from <app-adresse> to any port 7500 proto tcp
ufw enable
ufw status             # muss "active" zeigen
```

Gegenprobe vom eigenen Rechner: `curl -m 5 http://<tang-adresse>:7500/adv` darf **keine** Antwort bekommen.

**Bei netcup** zusätzlich die Firewall im Server Control Panel nutzen. Sobald es dort eine eigene eingehende Regel gibt, ist alles andere eingehend gesperrt, also diese zusammen anlegen: TCP 22, TCP 7500 nur von der Adresse des App-Servers, UDP von Quellport 123 (Uhrzeit) und bei automatischer Adresse UDP von Quellport 67 nach 68 (DHCP). Der Server braucht eine IPv4-Adresse, die Variante „nur IPv6“ geht nicht.

Der Schlüssel dort muss nicht gesichert werden: Geht er verloren, hilft das Notfall-Passwort, und ein neuer Tang-Server ist schnell eingetragen. Am besten steht der Tang-Server auch bei einem anderen Hoster.

## 3. Ganze Platte verschlüsseln

Auf dem App-Server, **vor** der ersten Instanz (`malerhub new`):

```bash
malerhub encrypt
```

Der Befehl fragt nach Adresse (`http://<tang-adresse>:7500`) und Fingerabdruck, probt die Freigabe und zeigt ein Notfall-Passwort. Das gehört sofort in den Passwort-Manager. Erst wenn es zur Kontrolle eingefügt ist, startet der Server neu und verschlüsselt sich, je nach Platte in einigen Minuten. Den Fortschritt zeigt die Web-Konsole. Dabei nicht ausschalten: Bei einem Abbruch muss der Server neu installiert werden.

Unverschlüsselt bleibt nur `/boot` (Kernel und Startumgebung, keine Daten). Voraussetzung ist eine normale Installation mit einer ext4-Partition, wie sie die Hoster ausliefern. Gibt es weitere Partitionen (Swap, `/home`, `/var`) oder ein RAID, bricht der Befehl ab, ohne etwas zu ändern. Ein Server mit Daten lässt sich nicht nachträglich verschlüsseln: neuen Server verschlüsselt einrichten und das Backup zurückspielen.

## 4. Prüfen

Einmal `reboot`. Der Server muss ohne Eingriff wiederkommen. Danach:

```bash
findmnt -no SOURCE /                              # /dev/mapper/root: verschlüsselt
systemctl is-active nftables fail2ban docker cron # viermal "active"
nft list table inet malerhub | grep dport         # von außen nur 22, 80 und 443
sshd -T | grep -E '^(passwordauthentication|permitrootlogin)'   # no und prohibit-password (Ubuntu 24.04: without-password)
malerhub reboot-if-needed                         # "Kein Neustart nötig" (oder er startet neu), kein Fehler zum Tang-Server
```

Stimmt alles, ist der Server fertig. Weiter mit [MalerHub installieren](server.md#malerhub-installieren).

## Wenn der Tang-Server ausfällt

| Fall | Was passiert | Was tun |
|---|---|---|
| Tang-Server kurz weg | Die App läuft weiter, nur ein Neustart würde warten. Der automatische Neustart um 22:00 fällt aus. Der Alarm des Backups schlägt an, bis die Prüfung wieder gelingt, den Grund zeigt `cd /srv/malerhub/app && docker compose logs backup` | Tang-Server reparieren, dann `malerhub reboot-if-needed` |
| Server startet, während der Tang-Server weg ist | Er wartet und startet von selbst, sobald der Tang-Server antwortet. SSH geht so lange nicht | Warten oder an der Web-Konsole das Notfall-Passwort eingeben. Bleibt er trotz Tang-Server stehen (Ubuntu 24.04 nach vielen Stunden): beim Hoster neu starten |
| Tang-Server verloren oder Umzug auf einen anderen | wie oben | Neuen einrichten, dann `malerhub encrypt` noch einmal: stellt mit dem Notfall-Passwort auf ihn um |
| Der App-Server bekommt eine neue Adresse | Nach dem nächsten Neustart käme er nicht mehr zum Tang-Server | **Vor** dem Neustart: auf dem Tang-Server die neue Adresse freigeben und die alte entfernen (`ufw delete allow from <alte-adresse> to any port 7500 proto tcp`), dann `malerhub encrypt` noch einmal |
| App-Server gestohlen, gekündigt oder Verdacht darauf | Die Platte ist ohne Tang-Server nicht lesbar | Auf dem Tang-Server die Freigabe **löschen**: `ufw delete allow from <app-adresse> to any port 7500 proto tcp`, mit `ufw status` prüfen. Ein zusätzliches `ufw deny` wirkt nicht, die ältere Freigabe gilt weiter |
| Tang-Server **und** Notfall-Passwort weg | Der Server lässt sich nach dem nächsten Neustart nicht mehr öffnen | Neuer Server, Backup zurückspielen ([server.md](server.md#wenn-etwas-schiefgeht)) |
