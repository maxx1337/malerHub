# Datenschutz (DSGVO)

Verbindliche Regeln. Bei Zweifel: nachfragen, nicht bauen.

## Grundsätze

- **Hosting in Deutschland** (Hetzner). Keine Fremddienste mit Personendaten ohne AV-Vertrag und EU-Verarbeitung.
- **Datensparsamkeit:** nur speichern, was für den Zweck nötig ist. Neue personenbezogene Felder nur nach Rückfrage.
- **Löschfristen** pro Datenart festlegen und technisch umsetzen (Job). Beispiel Führerscheinkontrolle: Fotos nach Bestätigung sofort löschen; nur Prüfdatum, Prüfer, Klassen, Ablaufdatum, Ergebnis bleiben.
- **Rollen- und Rechtekonzept** von Anfang an (RLS + App-Autorisierung).
- **Audit-Log** für Ansehen/Ändern sensibler Daten; `details` nur IDs/Feldnamen, keine Inhalte.

## Keine Leistungs- oder Verhaltenskontrolle

- Keine Auswertungen wie „wer meldet wie oft“, keine Ranglisten, keine Aktivitätsstatistiken pro Person.
- Keine Bewegungsprofile. Standort nur, wo zwingend nötig, nur letzter bekannter Ort als Lager/Baustelle, kurze Aufbewahrung, Zugriffe protokolliert. `Permissions-Policy` sperrt Geolocation standardmäßig.

## Anmeldung

- Keine Handynummern: Das Büro teilt Einladungslinks selbst (QR-Code oder WhatsApp). Die WhatsApp-Nachricht enthält nur den Link, keinen Namen.
- Sitzungen speichern weder IP-Adresse noch Browserkennung. Login-Zeitpunkte sind für die App nicht lesbar (keine Auswertung, wer wann angemeldet war).
- Passkeys: nur öffentlicher Schlüssel, Gerätetyp und optionaler Name; die Biometrie bleibt auf dem Handy.
- Einladungen: nur Hash des Tokens; abgelaufene offene werden beim nächsten Link im Betrieb gelöscht, benutzte bleiben als Nachweis (wer wurde wann eingerichtet). Ein täglicher Job (03:15) löscht abgelaufene offene Einladungen und abgelaufene Sitzungen.
- E-Mail ist freiwillig (nur für die Microsoft-Anmeldung: Erstverknüpfung). Von Microsoft gespeichert wird nur die Objekt-ID (`oid`) des Kontos, kein Profil, kein Foto, keine Tokens.

## Handy (PWA)

- Service Worker speichert nur App-Dateien (Code, Icons) und die Offline-Seite – keine Seiten mit Daten.
- Fotos ohne Netz liegen nur bis zum erfolgreichen Upload in IndexedDB auf dem Handy und werden danach sofort gelöscht. Abmelden löscht sie (mit Warnung). Fehlgeschlagene Uploads löscht die Person selbst unter „Dieses Handy“.
- Kamera: nur Live-Aufnahme, keine Galerie. Fotos werden neu erzeugt, ohne EXIF-Daten (kein Aufnahmeort, kein Gerätemodell).
- Push: Erlaubnis nur nach Tipp. Gespeichert werden nur Endpunkt und Schlüssel (keine Gerätekennung, kein Browser). Löschen beim Ausschalten, Abmelden, wenn der Push-Dienst das Abo ablehnt, und mit der Person. **Benachrichtigungstexte ohne Namen oder andere Personendaten** (laufen über Google/Apple/Mozilla/Microsoft, verschlüsselt). Abos gesperrter Personen löscht der tägliche Job.
- Keine Auswertung, wer Benachrichtigungen erhält oder öffnet.

## Führerscheinkontrolle

- Fotos (Vorder-/Rückseite) nur für `admin`/`office`, nur über signierte URLs (120 s) mit Anmeldung; jedes Ansehen der Prüfseite steht im Audit-Log (nur IDs). Kein Abruf durch Geschäftsführung.
- **Nach Bestätigung werden die Fotos sofort gelöscht** (Datei und Verweis; Test beweist es). Bei Ablehnung werden sie ebenfalls gelöscht, der Fahrer fotografiert neu. Hängengebliebene Dateien entfernt der Job.
- Dauerhaft bleiben nur: Prüfdatum, Prüfer, Klassen, Ablaufdatum, Ergebnis (bzw. Ablehnungsgrund bis zur neuen Einreichung).
- Push-/Mail-Texte ohne Namen. Die Eskalations-Mail nennt nur die Anzahl überfälliger Prüfungen und den Link zur Übersicht.
- Keine Auswertung, wer wie schnell reagiert; die Übersicht zeigt nur den aktuellen Status je Fahrer.
- Offen: Aufbewahrungsfrist der Prüfergebnisse festlegen (Nachweispflicht des Halters) und als Job umsetzen.

## WinWorker-Import

- Nur Felder aus dem Vertrag `@malerhub/shared/winworker-import` (unbekannte Felder werden abgelehnt). Mitarbeitende: externe ID, Personalnummer, Vor-/Nachname, aktiv – keine Kontakt-, Geburts- oder Lohndaten. Kunden: nur ID + Name und nur mit aktiver Baustelle.
- Nur aktive Mitarbeitende und Baustellen werden übertragen; Ausgeschiedene fehlen im nächsten Schnappschuss.
- Staging (`import_staging_rows`): je Entität nur der neueste übernommene Schnappschuss (bei `held` zusätzlich der zurückgehaltene); ältere werden beim nächsten vollständigen Lauf gelöscht, unvollständige nach 24 h. Kein Lesezugriff für die App.
- Sync-Logs enthalten nur Entitäten, Anzahlen, Zeilenpositionen und Feldnamen.

## Logs

- Keine personenbezogenen Daten in Logs (keine Namen, E-Mails, Telefonnummern, Fotos, Tokens). IDs sind erlaubt.
- Fehlermeldungen an Clients ohne interne Details.

- Produktion: Caddy ohne Zugriffslogs, Postgres-Log ohne `DETAIL` (keine Werte aus Constraint-Fehlern), Container-Logs rotiert (50 MB je Dienst).

## Entwicklung und Tests

- **Keine echten Kundendaten** in Entwicklung, Tests, CI oder Fremddiensten. Nur generierte Daten (`packages/db/src/seed.ts`, Domain `example.test`).
- Seed ist in Produktion gesperrt.
- Next.js-Telemetrie aus (`NEXT_TELEMETRY_DISABLED=1`).

## Offene Punkte

- Löschkonzept je Modul. Backups halten gelöschte Daten noch bis ca. 35 Tage; Lösch-Jobs müssen nach einem Restore erneut laufen ([backup.md](backup.md)).
- Verzeichnis von Verarbeitungstätigkeiten, AV-Verträge (Hetzner) – organisatorisch, außerhalb des Repos.
