# 0028 Modul Aushänge (Infos vom Büro an alle)

**Status:** angenommen, umgesetzt (2026-12-17). Ergänzt [0017](0017-pwa-offline-push.md), [0019](0019-hintergrund-jobs.md).

**Kontext:** Infos an alle (Betriebsurlaub, neue Regeln, Termine) laufen heute über WhatsApp-Gruppen und Zettel am Lager. Wer neu ist oder nicht in der Gruppe, verpasst sie; private Handynummern sind in der Gruppe für alle sichtbar.

**Entscheidung:**
- **Modul `announcements`** (Route `/aushaenge`, pro Betrieb einschaltbar). Ein Aushang hat Überschrift (max. 120), Text (max. 4000), „oben anheften“ und optional „gilt bis“.
- **Formatierung (Ergänzung 2026-12-22, #102):** Der Text ist Markdown in derselben Spalte (keine Migration): Überschrift, fett, kursiv, Listen, Links; bisherige Texte bleiben lesbar. Anzeige mit `react-markdown` (MIT) über `FormattedText`, auf dem Server gerendert. HTML und Bilder sind abgeschaltet: kein Skript aus Texten, und fremde Bildadressen würden die IP jeder lesenden Person an fremde Server geben. Links nur `http(s)`, `mailto`, `tel`. Kein WYSIWYG-Editor (schwer, eigenes Format), stattdessen Knöpfe und Vorschau (`FormattedTextarea`).
- **Bild (Ergänzung 2026-12-24, #112):** Ein optionales Sachbild je Aushang, unter dem Text, mit großer Ansicht. Freigegeben wurde:
  - **Inhalt:** keine erkennbaren Personen, Kennzeichen, privaten Angaben oder Kundendaten (Hinweis im Formular, keine automatische Erkennung). Mit Bild ist eine Beschreibung (Alternativtext, max. 300) Pflicht.
  - **Speicher:** Spalten `photo_*`/`thumb_key` an `announcements`, Dateien im privaten Fotospeicher unter `announcements/<tenant>/<zufall>/`. JPEG bis 10 MiB und 4096 px. Der Server dekodiert jedes Bild ganz und erzeugt es neu ohne Metadaten (`server/jpeg-upload.ts`), dazu die Vorschau (480 px).
  - **Abruf:** App-Adressen mit 120 s Gültigkeit; jeder Abruf prüft Anmeldung, Modul, Betrieb und „gilt bis“. Nach Löschen, Ersetzen, Ablauf oder Modulabschaltung liefert auch eine noch gültige Adresse nichts mehr. Jede Bildversion hat eine neue `photo_id`, ein alter Link zeigt nie das neue Bild. Schon geladene Bilder kann die App nicht zurückholen.
  - **Neu mit Bild** über die Outbox (`POST /api/aushaenge`), Text und Bild gemeinsam oder gar nicht. Verarbeitete Idempotency-Keys bleiben dauerhaft in `announcement_requests` (ohne Person): Ein alter Upload legt auch nach dem Löschen nichts wieder an.
  - **Bearbeiten** nur mit Netz. Ein neues Bild geht direkt vom Formular an `POST /api/aushaenge/<id>`, bewusst nicht über die Outbox: Wer abbricht, ändert später nichts mehr. `revision` zählt jede Änderung; ein veralteter Stand wird abgelehnt (412) statt überschrieben.
  - **Löschen** mit dem Aushang, beim Ersetzen und beim Entfernen. Der Auftrag steht in derselben Transaktion in `announcement_file_deletions`; die App löscht sofort, der Job holt Fehlschläge nach und entfernt Dateien ohne Aushang nach einer Stunde.
- **Wer darf was:** Lesen alle im Betrieb; anlegen, ändern, löschen Admin und Büro (`announcements.manage`, RLS `permitted("announcements.manage")`, freischaltbar, [ADR 0031](0031-konfigurierbare-rechte.md)). Ändern löst nur mit „Alle erneut benachrichtigen“ eine neue Benachrichtigung aus ([ADR 0043](0043-weitere-pushes-und-lesehaekchen.md)).
- **Kein Personenbezug in der Tabelle:** kein Verfasser, **keine Lesebestätigung je Person**. „Neu“ zählt jede Person nur für sich über `inbox_reads` (Eingang `announcements`, ein Zeitpunkt, keine Historie); niemand sieht, wer gelesen hat. Wer Aushänge schreibt, sieht nur die Anzahl ([ADR 0043](0043-weitere-pushes-und-lesehaekchen.md)). Wer schreibt, hat den Aushang damit „gesehen“ (kein Push an sich selbst).
- **Benachrichtigung:** Job `announcements-tick` (sofort nach dem Anlegen, sonst alle 15 min) schickt allen aktiven Personen, für die der Aushang neu ist, einen Push „Es gibt einen neuen Aushang vom Büro.“ ohne Inhalt (der Text kann Personendaten enthalten), höchstens einmal (`notified_at` vorher bedingt gesetzt).
- **Zähler am App-Symbol:** zählt neue Aushänge (alle) und neue Meldungen (Admin/Büro) zusammen, eine Funktion `badgeCounts` für App und Push.
- **Löschfrist:** Mit „gilt bis“ ab dem Folgetag nicht mehr sichtbar und vom Job gelöscht (Policy erlaubt dem Job nur abgelaufene). Ohne Datum bis zum Löschen durch Büro/Admin.
- **Protokoll:** Anlegen, Ändern, Löschen (`announcement`, nur ID).

**Folgen:**
- Migrationen 0033/0034, für Bilder 0055/0056, Recht `announcements.manage`, Modul in Seed und `pnpm db:module`, Live-Thema `announcements`.
- Startseite „Heute“ zeigt „N neue Aushänge“ für jede Person.
- Hinweis im Formular: keine Gesundheits- oder Privatangaben über Personen. Technisch nicht verhindert.
- Offen: PDF-Anhänge, mehrere Bilder, Aushang nur für bestimmte Rollen, Aushänge ohne Datum nach fester Frist automatisch löschen.
