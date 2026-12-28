# 0037 Speicher des App-Servers mit LUKS verschlüsseln, Freigabe über Tang

**Status:** angenommen (2026-12-28), umgesetzt in `infra/server/setup-storage.sh` und `setup-tang.sh` ([operations.md](../operations.md#verschlüsselter-speicher))

**Kontext:** Datenbank, Fotos und Secrets liegen auf einem VPS. Backups oder Snapshots des Hosters kopieren den ganzen Server samt Schlüsseln, beim VPS lassen sie sich oft nicht verlässlich abschalten und Verschlüsselung ist nicht zugesagt. Eine Kopie oder ein ausgemusterter Datenträger soll wertlos sein. Neustarts um 22:00 sollen trotzdem ohne Eingriff laufen, ein Passwort beim Start scheidet also aus.

**Entscheidung:**
- **LUKS2 in einer Containerdatei** (`/var/lib/luks/storage.img`, fest belegt). Darin: Docker (`/var/lib/docker`, `/var/lib/containerd`), `/opt`, `/etc/malerhub`, `/var/lib/malerhub`, `/home/malerhub` und die Auslagerungsdatei, eingehängt an den üblichen Pfaden.
- **Freigabe mit Clevis und Tang.** Tang läuft auf dem Monitoring-Server und ist nur für die Adresse des App-Servers erreichbar. Er erfährt den Schlüssel nie und braucht kein TLS; der Fingerabdruck seines Schlüssels wird beim Einrichten fest hinterlegt.
- **Eigener Dienst `storage-unlock`** statt der Automatik von Clevis: Die entsperrt nur Blockgeräte, keine Dateien.
- **Notfall-Passwort und Sicherung des LUKS-Headers** liegen offline.
- **Docker startet nur mit eingehängtem Speicher**, doppelt gesichert: systemd-Regeln und unveränderliche leere Ordner darunter.
- **Tang nicht erreichbar:** SSH geht, der Dienst versucht es alle 30 Sekunden weiter. Den Neustart um 22:00 löst auf dem App-Server nur ein eigener Job aus (`storage-reboot`), der unmittelbar davor die Freigabe prüft. Der Neustart durch `unattended-upgrades` ist dort abgeschaltet. Ohne Freigabe gibt es keinen Neustart, sondern einen Alarm, und am nächsten Abend einen neuen Versuch.
- **Keine Speicherabbilder** (Core-Dumps, kdump), sie enthielten Daten und Schlüssel. Kein `qemu-guest-agent`: Er hält für Snapshots alle Dateisysteme an, bei einem Dateisystem in einer Datei kann das hängen.

**Verworfen:**
- *Eigene Partition:* etwas schneller, aber die Systempartition müsste im Rettungssystem verkleinert werden.
- *Neuinstallation mit ganz verschlüsselter Platte:* deckt auch das System ab, hängt aber vom Hoster ab. Ohne Tang wäre nicht einmal SSH erreichbar.
- *Backup des Hosters abschalten und nicht verschlüsseln:* nicht bei jedem Hoster möglich.

**Was LUKS nicht leistet:**
- **Kein Schutz gegen einen Einbruch in den laufenden Server.** Dort ist der Speicher entsperrt, wer root oder die Gruppe `docker` hat, liest alles. Dagegen helfen Härtung, Updates und die Trennung der Rechte.
- Wer das Hoster-Konto hat, kann den Server oder eine Kopie unter derselben Adresse starten, Tang gibt ihn dann frei. Darum 2FA, und bei Verdacht Tang abschalten.
- Ein Snapshot mit Arbeitsspeicher enthält den Schlüssel.
- Unverschlüsselt bleiben das System, das Home des Administrators (SSH-Zugang) und `/var/log`: höchstens 14 Tage, mit IP-Adressen aus SSH-Zugriffen, ohne App-Daten. So lässt sich ein gescheitertes Entsperren untersuchen.

**Folgen:**
- Der Monitoring-Server wird zuerst eingerichtet und ist für jeden Neustart der Produktion nötig. Er steht bei einem **anderen Hoster**, sonst liegen Kopie und Freigabe beim selben Anbieter.
- Fällt er ganz aus, kommt kein Alarm ([ADR 0027](0027-monitoring-uptime-kuma.md)). Der laufende App-Server ist davon nicht betroffen.
- Verlust von Tang ist kein Datenverlust: mit dem Notfall-Passwort entsperren und neu binden. Verlust von Tang **und** Notfall-Passwort heißt Wiederherstellung aus dem Backup.
- Die Größe steht beim Einrichten fest (Standard 50 GB).
