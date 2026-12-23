# 0002 Kein Supabase

**Status:** angenommen (2026-12-13)

**Kontext:** Supabase böte Postgres, Auth und Storage aus einer Hand.

**Entscheidung:** Kein Supabase. Gründe: Passkeys dort noch experimentell; Vertragspartner für Datenschutz außerhalb der EU; lokale Entwicklung braucht Docker; geringer Mehrwert, weil ohnehin ein eigener Server betrieben wird.

**Folgen:** Auth (Better Auth), Storage (S3-kompatibel) und Jobs (pg-boss) selbst integrieren. Supabase bleibt als reine Postgres-Datenbank eine Option, falls der Betrieb zu aufwendig wird.
