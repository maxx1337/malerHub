# Security

## Mandantentrennung (zwei Schichten, beide Pflicht)

1. **App-Autorisierung:** zentrale Prüfung von Tenant, Rolle, Besitz pro Anfrage (kommt mit Strang 2).
2. **Postgres-RLS** ([ADR 0005](adr/0005-rls-zusaetzlich.md)).

### Datenbank-Rollen

| Rolle | Zweck |
|---|---|
| `app_user` | NOLOGIN-Gruppenrolle, Träger aller Policies und `GRANT`s. Kein Superuser, kein `BYPASSRLS`. Angelegt in Migration 0000. |
| Login-Rolle der App (z. B. `app_login`) | `LOGIN`, Mitglied von `app_user` (`GRANT app_user TO app_login`), sonst keine Rechte. Steht in `DATABASE_URL`. Anlage mit Passwort durch `infra/postgres/bin/mh-db-roles`, nicht per Migration ([operations.md](operations.md)). |
| Owner-/Migrationsrolle (`app_owner`) | Besitzt Datenbank und Tabellen, führt Migrationen und `pg_dump` aus (`MIGRATION_DATABASE_URL`). In Produktion `BYPASSRLS`, kein Superuser ([ADR 0015](adr/0015-backups-pgbackrest.md)). |

Der Postgres-CI-Job verbindet die App-Sicht der Tests über eine solche Login-Rolle (`app_login`) – wie in Produktion.

### So funktioniert `withTenant`

```ts
await db().withTenant({ tenantId, userId, role }, async (tx) => {
  return tx.select().from(users); // RLS filtert automatisch
});
```

In einer Transaktion, in einem Roundtrip: `set_config('role', 'app_user', true)` (= `SET LOCAL ROLE app_user`) und `set_config('app.tenant_id'|'app.user_id'|'app.role', …, true)`.
Die Werte gelten nur bis zum Ende der Transaktion. Ohne Kontext: keine Zeilen.

### RLS-Policy schreiben (Muster)

```ts
import { appUser, currentTenantId, currentUserId, roleIn } from "./_rls";

pgPolicy("x_select", {
  for: "select",
  to: appUser,
  using: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin", "office")} or ${t.userId} = ${currentUserId})`,
}),
```

Regeln:
- Jede Tabelle `.enableRLS()` + `FORCE ROW LEVEL SECURITY` in einer Custom-Migration + minimale `GRANT`s an `app_user`.
- `withCheck` bei INSERT/UPDATE immer mit `tenant_id = current`.
- Persönliche Tabellen: `worker` nur eigene Zeilen.
- Protokoll-Tabellen: kein UPDATE/DELETE-Grant.
- Jede Tabelle bekommt RLS-Tests (siehe [testing.md](testing.md)).

### Durchsetzung

- App-Code erhält nur `AppDatabase` (`withTenant`, `ping`).
- Biome `noRestrictedImports` verbietet in `apps/*`: `@malerhub/db/admin`, `@malerhub/db/testing`, `postgres`, `@electric-sql/pglite`, `drizzle-orm/postgres-js`, `drizzle-orm/pglite`.
- Strukturtest: jede Tabelle in `public` hat RLS aktiviert und erzwungen; jede Tabelle mit `tenant_id` hat Policies; `app_user` ist kein Superuser und hat kein `BYPASSRLS`.

## HTTP

- Sicherheits-Header und CSP in `apps/web/next.config.ts` (CSP, `nosniff`, `frame-ancestors 'none'`, Referrer-Policy, Permissions-Policy: Kamera ja, Standort nein). E2E prüft die Header.
- HSTS (2 Jahre, `includeSubDomains`, ohne `preload`) setzt Caddy (`infra/caddy/Caddyfile`); der Smoke-Test prüft HSTS, CSP und HTTP→HTTPS.
- TODO Strang 3: nonce-basierte CSP ohne `'unsafe-inline'`.
- TODO Strang 2/6: Rate Limiting auf Auth- und Import-Endpunkten.

## Secrets

- Nie im Repo. `.env.example` pflegen. Umgebungsvariablen zentral geprüft (`packages/shared/src/env.ts`); Fehlermeldungen nennen nur Namen, nie Werte.
- Sensible Felder (Tokens) später AES-256-GCM-verschlüsselt, Schlüssel nur aus Env.

## Abhängigkeiten

- Renovate (`renovate.json`), `pnpm audit --prod` in CI.

## Betrieb

Postgres nie öffentlich (kein veröffentlichter Port, App-Netz `internal`); Hetzner-Cloud-Firewall nur 80/443 (+ SSH mit Key, feste IPs); Caddy mit automatischem HTTPS/HSTS; Container ohne Capabilities, `no-new-privileges`, App-Dateisystem schreibgeschützt. Details: [operations.md](operations.md), Backups: [backup.md](backup.md).
