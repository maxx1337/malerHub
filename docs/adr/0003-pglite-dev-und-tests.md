# 0003 PGlite für lokale Entwicklung und Tests

**Status:** angenommen (2026-12-13)

**Kontext:** Entwicklung und Tests sollen ohne Docker laufen, aber echtes Postgres-Verhalten (RLS, Rollen, Policies) prüfen.

**Entscheidung:**
- Vitest: pro Testdatei ein frisches PGlite im Speicher, echte Migrationen, Seed (`createTestDatabase()`).
- Dev/E2E: PGlite über `@electric-sql/pglite-socket` als Postgres-Server, Daten in `./.pgdata`; `pnpm dev` startet DB und App.
- Zusätzlich CI-Job gegen echtes Postgres (Service-Container): gleiche Tests mit `TEST_DATABASE_URL`.

**Folgen:** PGlite erlaubt nur eine Verbindung → Pool-Größe 1 in Dev/Test. pg-boss-Jobs in Unit-Tests direkt als Funktion aufrufen; echten Queue-Betrieb nur gegen echtes Postgres testen. PGlite läuft als Superuser; RLS greift trotzdem, weil `withTenant` per `SET LOCAL ROLE app_user` wechselt.
