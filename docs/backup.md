# Backups und Wiederherstellung

> Ein Backup, das nie zurückgespielt wurde, zählt nicht. Deshalb läuft jede Woche von selbst eine Probe-Wiederherstellung.

Einrichten: [server.md, „MalerHub installieren“](server.md#malerhub-installieren). Befehle: [Alltag](server.md#alltag). Zurückspielen: [Wenn etwas schiefgeht](server.md#wenn-etwas-schiefgeht). Diese Seite erklärt, was gesichert wird und was das für den Datenschutz heißt.

## Überblick

| Was | Wie |
|---|---|
| Inhalt | die ganze Datenbank einer Instanz (`pg_dump`) |
| Häufigkeit | stündlich, dazu vor jedem neuen Stand der Produktion und vor der wöchentlichen Wartung |
| Ziel | S3-Speicher bei einem anderen Anbieter als der Server, in Deutschland, mit AV-Vertrag |
| Verschlüsselung | auf dem Server, bevor etwas hinausgeht (restic, `BACKUP_PASSWORD`). Der Anbieter sieht keine Inhalte |
| Aufbewahrung | 48 Stunden lang jedes, danach 30 Tage lang eines je Tag |
| Probe-Wiederherstellung | wöchentlich in eine Wegwerf-Datenbank, Tabellen und Zugriffsregeln werden verglichen |
| Alarm | bleibt ein Backup aus, scheitert die Probe oder fehlt der externe Speicher: `BACKUP_PING_URL` |
| Zurückspielen | in eine zweite Datenbank daneben, dann Tausch in einem Schritt. Bis dahin bleibt die bisherige unverändert. Braucht kurz doppelt so viel Platz |
| Möglicher Datenverlust (RPO) | rund eine Stunde |

**Ohne die `.env` der Instanz ist kein Backup lesbar.** Sie liegt deshalb zusätzlich im Passwort-Manager.

Umgesetzt in [`server/backup.sh`](../server/backup.sh), geprüft in [`server/test.sh`](../server/test.sh) (auch gescheiterte Backups, leere Datenbank, Wiederherstellung auf einem neuen Server). Warum stündlich und ohne fortlaufendes WAL-Archiv: [ADR 0039](adr/0039-einfacher-server.md).

## Schutz gegen gelöschte Backups

Wer den Server übernimmt, hat auch den Zugang zum Backup-Speicher. Deshalb im Bucket **Versionierung** einschalten, alte Versionen nach 7 Tagen löschen lassen und dem Zugang das Recht zum Löschen von Versionen (`DeleteObjectVersion`) nicht geben. Gelöschte Backups lassen sich dann 7 Tage lang beim Anbieter zurückholen.

Object Lock mit langer Frist passt hier nicht: Er verlängert die Löschfrist unten.

Snapshots und Backups des Hosters ersetzen das nicht: gleiches Konto, zu selten, nicht geprobt. Sie enthalten auf einem verschlüsselten Server nur verschlüsselte Daten ([ADR 0040](adr/0040-ganze-platte-verschluesseln.md)).

## Was nicht im Backup ist

- **Fotos.** Führerscheinfotos müssen nach der Prüfung sofort und endgültig weg, in Backups lebten sie weiter. Nach dem Verlust eines Servers fehlen auch die Fotos zu Meldungen und Aushängen.
- **Lernpakete** der Unterweisungen: Das Büro lädt sie neu hoch und veröffentlicht. Nachweise und Unterschriften stehen in der Datenbank und sind gesichert.
- **Logo und App-Symbol** der Betriebe: neu hochladen. Name, Farbe und Kontaktdaten stehen in der Datenbank und sind gesichert.
- **Testinstanzen.** Sie enthalten nur Demo-Daten.

Liegen Fotos in S3 statt auf dem Server: eigener Bucket **ohne** Object Lock und **ohne** Versionierung. Als Sicherheitsnetz dort alles unter `license-check/` nach 30 Tagen löschen lassen. Normal löscht die App diese Fotos schon bei Bestätigung oder Ablehnung.

## Aufbewahrung und Löschfristen (DSGVO)

- Gelöschte Daten sind nach höchstens rund **37 Tagen** auch aus den Backups weg: 30 Tage Aufbewahrung und 7 Tage für alte Versionen im Bucket. Fallen Backups aus, entsprechend später, weil erst das nächste erfolgreiche aufräumt. Diese Frist gehört ins Verzeichnis der Verarbeitungstätigkeiten.
- Nach jeder Wiederherstellung müssen Löschungen nach dem Zeitpunkt des Backups erneut passieren. Das machen die Lösch-Jobs der App: Sie sind idempotent und laufen nach dem Zurückspielen von selbst wieder (Pflicht für jedes Modul, siehe Skill `neues-modul`). Löschungen von Hand (z. B. eine Person entfernen) kennt der Job nicht: seit dem Backup vorgenommene wiederholen.
