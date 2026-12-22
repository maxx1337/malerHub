# 0013 WinWorker-Sync: Schnappschuss-Vertrag und mehrschichtiger Schreibschutz

**Status:** angenommen (2026-12-13), ergänzt [0010](0010-winworker-readonly.md)

**Kontext:** Der Sync-Dienst liest WinWorker ohne Änderungsprotokoll (kein CDC). Ein Fehler darf weder WinWorker verändern noch in der App massenhaft Daten deaktivieren.

**Entscheidung:**
- Vertrag v1 in `@malerhub/shared/winworker-import` (Zod), von Sync-Dienst und Import-API gemeinsam genutzt. Pro Lauf und Entität ein **vollständiger Schnappschuss** in Blöcken (≤ 500 Zeilen) mit `runId` und `Idempotency-Key`. Der Mandant ergibt sich nur aus dem API-Key.
- Felder minimal; Mitarbeitende ohne Kontakt-/Personaldaten, Kunden nur ID + Name und nur, wenn an einer aktiven Baustelle.
- Schreibschutz in vier Schichten: Read-only-DB-Benutzer mit `DENY`, Rechteprüfung beim Start (Abbruch bei mehr als Leserechten), `ApplicationIntent=ReadOnly`, Prüfung jeder Abfrage (nur SELECT).
- Leere oder zu > 10 % ungültige Schnappschüsse werden nicht gesendet (Ausnahme: die vier optionalen Entitäten aus [ADR 0032](0032-adresse-fuer-eingeplante-baustellen.md) dürfen leer sein).

**Folgen:** Einfach und robust ohne Änderungsverfolgung in WinWorker; pro Lauf etwas mehr Datenvolumen (bei ~20 Mitarbeitenden unkritisch). Neue Felder mit Personenbezug = Vertragsänderung nach Rückfrage. Die Import-API muss Schnappschüsse erst nach dem letzten Block übernehmen.
