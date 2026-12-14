# 0005 RLS zusätzlich zur App-Autorisierung

**Status:** angenommen (2026-12-13)

**Kontext:** Mandantenfähigkeit ist Pflicht; ein vergessenes `where tenant_id = …` darf keine Daten anderer Betriebe preisgeben.

**Entscheidung:** Zwei Schichten, beide Pflicht:
1. App-Autorisierung (Tenant, Rolle, Besitz) zentral im Code, mit Tests.
2. Postgres-RLS als zweite Linie:
   - Jede Tabelle: `ENABLE` + `FORCE ROW LEVEL SECURITY`, Policies im Drizzle-Schema (`pgPolicy`).
   - App-Rolle `app_user`: kein Superuser, kein `BYPASSRLS`, nur nötige `GRANT`s.
   - `withTenant(ctx, fn)` öffnet eine Transaktion, setzt `SET LOCAL ROLE app_user` und per `set_config(…, true)` die Werte `app.tenant_id`, `app.user_id` und **`app.role`**. Policies lesen sie über `app_current_tenant_id()`, `app_current_user_id()`, `app_current_role()`.
   - `app.role` ergänzt die Vorgabe (tenant_id, user_id), damit Policies rollenabhängig sein können, ohne in einer Policy die `users`-Tabelle abzufragen (würde bei `users` selbst rekursiv). Vertrauensniveau wie `app.tenant_id`: wird ausschließlich vom Server aus der Session gesetzt.
   - Ohne Kontext liefern alle Policies keine Zeilen.
   - App-Code bekommt nur `AppDatabase` (`withTenant`, `ping`). Roher Zugriff (`@malerhub/db/admin`, Treiber) ist in `apps/*` per Biome-Regel verboten.
   - Migrationen/Seed laufen mit separater Owner-Rolle. Für Datenmigrationen auf Tabellen mit `FORCE RLS` braucht diese Rolle in Produktion `BYPASSRLS` (festgelegt in [ADR 0018](0018-backups-pgbackrest.md): `app_owner` mit `BYPASSRLS`, kein Superuser).

**Folgen:** Jede neue Tabelle braucht Policies und einen RLS-Test (Mandant A sieht B nicht; Worker sieht nur Eigenes). Ein Strukturtest prüft, dass jede Tabelle RLS aktiviert und erzwungen hat.
