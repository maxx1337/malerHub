# 0014 Anmeldung: Better Auth auf `users`, eigene DB-Rolle, Einladung per Link

**Status:** angenommen (2026-12-14). Ergänzt [0005](0005-rls-zusaetzlich.md).

**Kontext:** Anmeldung mit Better Auth, selbst gehostet, Daten in unserer Postgres ([ADR 0002](0002-kein-supabase.md)); kein Passwort, Baustelle per Passkey über Einladungslink. Better Auth muss vor der Anmeldung Sitzungen, Passkeys und Personen finden, also ohne Mandanten-Kontext. Die App darf aber nur über `withTenant` (Rolle `app_user`) auf Daten zugreifen. Baustellen-Mitarbeitende haben oft keine E-Mail; Einladungen laufen über das Büro (QR-Code bzw. Link per WhatsApp, kein SMS-Dienst).

**Entscheidung:**
- **Benutzer-Modell = `users`.** Better Auth nutzt unsere Tabelle direkt (`name` → `display_name`, Zusatzfelder `tenant_id`, `role_key`, `status`). Ein Benutzer gehört zu genau einem Betrieb. Neue Spalte nur `email_verified`.
- **Kein Organization-Plugin.** Der Betrieb ergibt sich aus `users.tenant_id`; Mitgliedschaft und Rolle liegen schon in `users` (ADR 0011). Das Plugin brächte eine doppelte Mitgliedertabelle und E-Mail-Einladungen, die wir nicht brauchen.
- **Eigene DB-Rolle `auth_service`** (NOLOGIN, kein BYPASSRLS). Jeder Better-Auth-Zugriff läuft in einer Transaktion mit `SET LOCAL ROLE auth_service` (`@malerhub/db/auth`). Sie sieht nur `sessions`, `accounts`, `verifications`, `passkeys`, `invitations` (nur Token-Hash lesen, `used_at` setzen) und wenige Spalten von `users`/`tenants` (später auch Entra-Konfiguration, Domains und Betreiber-Tabellen, [ADR 0015](0015-entra-pro-betrieb.md), [0021](0021-betreiber-oberflaeche.md), [0022](0022-eigene-domains.md)); kein Anlegen/Löschen von Personen, keine fachlichen Tabellen. `tenant_id` der Anmelde-Tabellen setzt ein Trigger aus `users`.
- **Einladung:** Admin/Büro erzeugt einen Link (24 h, einmalig, nur SHA-256-Hash gespeichert, Token im URL-Fragment). Die Seite tauscht das Token gegen ein signiertes httpOnly-Cookie (15 min) und richtet damit einen Passkey ein; erst bei erfolgreicher Einrichtung wird die Einladung verbraucht. Neuer Link macht alte ungültig. Verlorenes Handy: Büro setzt den Zugang zurück und schickt einen neuen Link.
- **Kein Passwort.** Passwort-, Profil- und E-Mail-Endpunkte von Better Auth sind abgeschaltet. Sitzungen ohne IP-Adresse und Browserkennung, 30 Tage, verlängern sich bei Nutzung.
- **Microsoft Entra** (Büro/Geschäftsführung): optionale Anbindung pro Betrieb, siehe [ADR 0015](0015-entra-pro-betrieb.md). Kein Magic Link.

**Folgen:**
- Die Login-Rolle der App (z. B. `app_login`) braucht zusätzlich `GRANT auth_service TO app_login` (siehe [security.md](../security.md#datenbank-rollen)).
- In `apps/*` darf nur `src/server/db.ts` `@malerhub/db/auth` importieren (Biome).
- Verschachtelte `auth_service`-Zugriffe (Better-Auth-Hooks in Transaktionen) nutzen die laufende Transaktion; `withTenant` darf darin nicht aufgerufen werden.
- Mehrere Betriebe pro Person bräuchten eine neue Entscheidung.
