# 0018 Backups mit pgBackRest, pg_dump und monatlichem Restore-Test

**Status:** angenommen (2026-12-14)

**Kontext:** ADR 0008 fordert kontinuierliche Backups mit Point-in-Time-Recovery (WAL-G oder pgBackRest), zusätzlich `pg_dump` an einen zweiten Ort und einen automatisierten Restore-Test.

**Entscheidung:**
- **pgBackRest** für WAL-Archiv und Basis-Backups in S3-kompatiblen Object Storage, client-seitig verschlüsselt (AES-256). Gründe: Paket aus dem signierten PGDG-Repo (kein Binär-Download), Konfiguration komplett über Umgebungsvariablen (keine Secrets in Dateien), eingebaute Aufbewahrung, `check`, asynchrones Archiv, `--delta`-Restore.
  Risiko: Das Projekt war im April 2026 kurz eingestellt und wird seit Mai 2026 von mehreren Sponsoren weitergeführt (Version 2.60, Oktober 2026). Ausweichoption: WAL-G – die Schnittstelle bei uns ist schmal (`archive_command`, `mh-backup`, `mh-restore`, `mh-restore-test`).
- **pg_dump** täglich, mit age an einen öffentlichen Schlüssel verschlüsselt, in einen zweiten Bucket an einem anderen deutschen Standort. Unabhängig von pgBackRest-Format und -Schlüssel.
- **Restore-Test** monatlich per systemd-Timer in einem isolierten Einmal-Container: PITR bis zum Ende des Archivs + Dump-Restore + Integritätsprüfungen, Bericht ohne Personendaten. `deploy.sh` verweigert Deployments ohne erfolgreichen Test der letzten 31 Tage.
- **Owner-Rolle `app_owner` mit `BYPASSRLS`** (kein Superuser), weil alle Tabellen `FORCE RLS` haben und Migrationen/`pg_dump` alle Zeilen sehen müssen. Die App nutzt `app_login` (Mitglied der App-Rollen ohne `INHERIT`, Rechte erst nach `SET ROLE`). Ergänzt ADR 0005.
- Postgres-Version wie im CI-Job (17).

**Folgen:** Backups sind bis ca. 35 Tage nach einer Löschung noch vorhanden (Löschkonzept berücksichtigt das). Der Smoke-Test `infra/test/smoke.sh` prüft den ganzen Ablauf in CI. Schlüssel (`BACKUP_CIPHER_PASS`, age-Identität) müssen offline gesichert sein.
