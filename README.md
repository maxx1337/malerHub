# MalerHub

PWA für Handwerksbetriebe (Büro + Baustelle), mandantenfähig. Einstieg für Entwicklung: [AGENTS.md](AGENTS.md).

```bash
pnpm install
pnpm dev        # PGlite + Next.js auf http://localhost:3000
pnpm test       # Vitest inkl. RLS-Tests
```

## Lokal starten

Voraussetzungen: Node ≥ 22, pnpm 10. Kein Docker nötig.

1. **Einmalig:** `pnpm install`
2. **Starten:** `pnpm dev` – legt beim ersten Start die lokale DB in `.pgdata/` an, migriert und befüllt sie mit erfundenen Testdaten. App: http://localhost:3000
3. **Anmelden:** Es gibt kein Passwort, nur Einladungslink + Passkey. Bei laufendem `pnpm dev` in einem zweiten Terminal einen Link erzeugen:

   ```bash
   # Bash
   MIGRATION_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/postgres \
     pnpm auth:invite --tenant muster-maler --email aadmin@example.test
   ```

   ```powershell
   # PowerShell
   $env:MIGRATION_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:54329/postgres"
   pnpm auth:invite --tenant muster-maler --email aadmin@example.test
   ```

   Den ausgegebenen Link in Chrome öffnen und einen Passkey anlegen. Ohne echten Passkey: DevTools (F12) → ⋮ → More tools → WebAuthn → „Enable virtual authenticator environment“ → „Add authenticator“.

### Testkonten (Seed, erfundene Daten)

| Betrieb (`--tenant`) | E-Mail | Rolle |
|---|---|---|
| `muster-maler` | `aadmin@example.test` | admin |
| | `aoffice@example.test` | office |
| | `amanagement@example.test` | management |
| | `aworker1@example.test`, `aworker2@example.test` | worker |
| `beispiel-farbwerk` | `badmin@example.test` | admin |
| | `boffice@example.test` | office |
| | `bmanagement@example.test` | management |
| | `bworker1@example.test` | worker |

### Neu anfangen

`pnpm dev` beenden, `.pgdata/` löschen, `pnpm dev` erneut starten – DB wird frisch migriert und befüllt.

**Port 3000 oder 54329 belegt (`EADDRINUSE`)?** Dann läuft noch ein alter Dev-Server. Prozess finden und beenden, z. B. unter Windows:

```powershell
Get-NetTCPConnection -LocalPort 3000,54329 -State Listen | Select-Object LocalPort, OwningProcess
taskkill /T /F /PID <OwningProcess>
```
