# 0020 Mailversand per SMTP

**Status:** angenommen (2026-12-14). Ergänzt [0019](0019-hintergrund-jobs.md).

**Kontext:** Mails (Eskalationen der Führerscheinkontrolle, später Fristen und ggf. Magic Link) liefen bisher nur ins Log. Entscheidung des Auftraggebers: ein Standard-SMTP-Server des Betreibers per Konfiguration; später soll ein Betrieb optional einen eigenen SMTP-Server hinterlegen können. Bei Hetzner Cloud sind ausgehend die Ports 25 und 465 standardmäßig gesperrt, 587 ist offen.

**Entscheidung:**
- **SMTP über `nodemailer`** hinter dem bestehenden Adapter `apps/web/src/server/mail.ts`. `MAIL_TRANSPORT=smtp` mit `SMTP_HOST`, `SMTP_PORT` (Standard 587), `SMTP_USER`/`SMTP_PASSWORD` (nur zusammen) und `MAIL_FROM`. Zugangsdaten nur in der Umgebung (`infra/app.env`), nie im Repo. Ohne Konfiguration bleibt `log`.
- **TLS ist Pflicht:** 465 = TLS ab Verbindungsbeginn, sonst STARTTLS mit `requireTLS`, mindestens TLS 1.2. Klartext nur zu `localhost` (lokaler Testserver).
- **Keine Personendaten im Log:** kein SMTP-Protokoll-Log; Fehler werden als `MailError` nur mit Code (z. B. `EAUTH`, `EENVELOPE`) weitergegeben, nie mit Serverantwort (enthält oft Adressen).
- **Anbieter:** Verarbeitung in der EU und AV-Vertrag Pflicht (docs/privacy.md). Absender-Domain mit SPF/DKIM/DMARC beim Anbieter einrichten. Mail-Texte bleiben ohne Namen (ADR 0019).

**Geplant (noch nicht umgesetzt): eigener SMTP-Server pro Betrieb.** Tabelle `smtp_configs` (eine Zeile je Betrieb, `tenant_id`, RLS), Passwort AES-256-GCM-verschlüsselt mit `DATA_ENCRYPTION_KEY` und Betriebs-ID als AAD (wie `entra_configs`, ADR 0015). Lesen nur `job_service` (Versand) und Admin ohne Secret. Reihenfolge beim Versand: Betriebs-SMTP, sonst Standard-SMTP, sonst Log. Einrichten zuerst per Betreiber-Skript, später durch Admins in der App (mit Testmail).

**Folgen:**
- Ein Versandfehler bricht den Lauf für diesen Betrieb ab (pg-boss wiederholt). Die Eskalation selbst ist dann bereits vermerkt und wird nicht erneut gesendet; das Büro sieht überfällige Prüfungen weiter in der Übersicht. Eine eigene Mail-Queue mit Wiederholung ist möglich, wenn Mails wichtiger werden.
- Kosten entstehen nur beim gewählten SMTP-Anbieter (Auswahl beim Betreiber).
