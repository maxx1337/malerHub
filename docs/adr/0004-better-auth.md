# 0004 Better Auth statt Supabase Auth

**Status:** angenommen (2026-12-13), Umsetzung in Strang 2

**Kontext:** Büro/Geschäftsführung melden sich mit Microsoft 365 (Entra ID) an, Baustelle mit Passkeys über Einladungslinks. Kein Passwort-Login für Baustellen-Nutzer.

**Entscheidung:** Better Auth, selbst gehostet, Daten in unserer Postgres. Plugins: Passkey, Magic Link, Organization, Microsoft/Entra (OIDC).

**Folgen:** Auth-Tabellen liegen in unserer DB und brauchen ebenfalls Mandanten-Bezug bzw. RLS. Abbildung Better-Auth-Organization ↔ `tenants` wird in Strang 2 festgelegt.
