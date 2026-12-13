# 0006 Drizzle ORM mit versionierten Migrationen

**Status:** angenommen (2026-12-13)

**Entscheidung:** Drizzle ORM + drizzle-kit. Schema in `packages/db/src/schema`, Migrationen in `packages/db/migrations` (SQL, eingecheckt). Policies via `pgPolicy`, Rolle `app_user` als `pgRole(...).existing()`. Was drizzle-kit nicht erzeugt (Rolle, Funktionen, `FORCE RLS`, `GRANT`s, Referenzdaten), kommt in Custom-Migrationen (`drizzle-kit generate --custom`).

**Folgen:** CI prüft, dass `db:generate` keine neue Migration erzeugt (Schema und Migrationen synchron). Migrationen nach Merge nie ändern, nur neue anlegen.
