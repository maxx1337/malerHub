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

## Logs

- Keine personenbezogenen Daten in Logs (keine Namen, E-Mails, Telefonnummern, Fotos, Tokens). IDs sind erlaubt.
- Fehlermeldungen an Clients ohne interne Details.

- Produktion: Caddy ohne Zugriffslogs, Postgres-Log ohne `DETAIL` (keine Werte aus Constraint-Fehlern), Container-Logs rotiert (50 MB je Dienst).

## Entwicklung und Tests

- **Keine echten Kundendaten** in Entwicklung, Tests, CI oder Fremddiensten. Nur generierte Daten (`packages/db/src/seed.ts`, Domain `example.test`).
- Seed ist in Produktion gesperrt.
- Next.js-Telemetrie aus (`NEXT_TELEMETRY_DISABLED=1`).

## Offene Punkte

- Löschkonzept je Modul. Backups halten gelöschte Daten noch bis zu 31 Tage; Lösch-Jobs müssen nach einem Restore erneut laufen ([backup.md](backup.md)).
- Verzeichnis von Verarbeitungstätigkeiten, AV-Verträge (Hetzner) – organisatorisch, außerhalb des Repos.
