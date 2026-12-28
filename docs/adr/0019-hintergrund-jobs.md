# 0019 Hintergrund-Jobs, Fotospeicher und Mail-Adapter

**Status:** angenommen (2026-12-14). Erstes Modul: Führerscheinkontrolle; die heutigen Queues stehen in [architecture.md](../architecture.md#hintergrund-jobs-adr-0019).

**Kontext:** Das erste Fachmodul braucht zeitgesteuerte Arbeit (Prüfaufgaben anlegen, Erinnerungen, Eskalation, Fotos löschen, Aufräumen), Benachrichtigungen an andere Personen und einen Speicher für Fotos, die nur kurz existieren dürfen. Ein Mail-Dienst ist noch nicht gewählt (Kosten).

**Entscheidung:**
- **pg-boss im Next.js-Prozess** (`src/instrumentation.ts`, nur wenn `JOBS_ENABLED`, Standard: an in Produktion). Kein eigener Worker-Container, kein Redis. Queues: `license-check-tick` (alle 30 min, Europe/Berlin, `singleton`) und `cleanup-daily` (03:15). Mehrere App-Instanzen sind sicher: pg-boss sperrt per `SKIP LOCKED`, die Handler sind idempotent.
- **Zwei neue NOLOGIN-Rollen** (Migration 0014):
  - `job_queue` besitzt die pg-boss-Tabellen im Schema `pgboss` (pg-boss verbindet mit `-c role=job_queue`, `createSchema: false`). Kein Zugriff auf Fachdaten.
  - `job_service` führt die Fachlogik aus, immer pro Mandant (`app.tenant_id` gesetzt, RLS-Policies je Tabelle). Liest nur die nötigen Spalten (Spalten-`GRANT`s), darf Erinnerungs-Zeitstempel setzen, Fotos und abgelaufene Prüfergebnisse löschen und abgelaufene Sitzungen/Einladungen sowie Push-Abos gesperrter Personen löschen.
  - Zugriff nur über `@malerhub/db/jobs`, importierbar nur in `apps/web/src/server/db.ts` (Biome).
- **Push an andere Personen nur über `job_service`**: Die App selbst (`app_user`) sieht weiterhin nur eigene Abos. Damit beantwortet sich die offene Frage aus ADR 0017.
- **Idempotenz:** Jede Stufe (Aufgabe, 1./2. Erinnerung, Eskalation, Ablaufwarnung, Ablehnung) hat einen Zeitstempel; gesetzt per bedingtem `UPDATE … WHERE stufe IS NULL RETURNING`, gesendet erst nach dem Commit. Höchstens eine Push-Nachricht pro Person und Lauf.
- **Fotospeicher hinter Adapter:** `local` (Standard; Dateien 0600, Ordner 0700) oder `s3` (S3-kompatibler Object Storage, SigV4 über `aws4fetch`). Fotos werden nie direkt ausgeliefert: Abruf über eine eigene Route mit **signierter URL** (HMAC-SHA256, Schlüssel per HKDF aus `BETTER_AUTH_SECRET`, 120 s gültig) **und** Sitzung + Recht `license.review`. Löschen: Zeile als `discarded_at` markieren → Datei löschen → Zeile löschen; der Job wiederholt Hängengebliebenes und entfernt verwaiste Dateien (> 1 h).
- **Mail hinter Adapter:** `log` (protokolliert Betreff und Empfängerzahl, nie Adressen), `smtp` ([ADR 0020](0020-mailversand-smtp.md)) und `fake` (Tests).
- **Modul-Registry** `apps/web/src/modules/registry.ts`, Aktivierung pro Betrieb in `tenants.settings.modules` (Betreiber: `pnpm db:module`).

**Folgen:**
- Produktion: Die Login-Rolle braucht `job_service` und `job_queue` (wie `auth_service`/`import_service` über `infra/postgres/bin/mh-roles.sh`, da `app_owner` keine Rollen anlegen darf). Lokaler Fotospeicher braucht ein beschreibbares Volume (Web-Container ist `read_only`).
- Eskalation per Mail erreicht in Produktion nur jemanden, wenn SMTP konfiguriert ist ([ADR 0020](0020-mailversand-smtp.md)); sonst sieht das Büro überfällige Prüfungen in der Übersicht.
- PDF-Nachweis mit `pdf-lib` und eingebetteter Noto Sans (OFL, auf lateinische Zeichen zugeschnitten, `apps/web/assets/fonts/README.md`). Zeichen außerhalb des Zuschnitts (z. B. ș, ț, Kyrillisch, Griechisch) fehlen.
