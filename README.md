# MalerHub

PWA für Handwerksbetriebe (Büro + Baustelle), mandantenfähig. Einstieg für Entwicklung: [AGENTS.md](AGENTS.md).

```bash
pnpm install
pnpm dev        # PGlite + Next.js auf http://localhost:3000
pnpm test       # Vitest inkl. RLS-Tests
```

## Lokal starten

Voraussetzungen: Node ≥ 22, pnpm 10. Kein Docker nötig.

1. **Einmalig:** `pnpm install` und `cp .env.example .env` (PowerShell: `Copy-Item .env.example .env`). Die `.env` im Hauptordner ist die einzige lokale Konfigurationsdatei: `pnpm dev` und die Skripte (`pnpm auth:*`, `pnpm db:*`) lesen sie. Keine `apps/web/.env.local` anlegen.
2. **Starten:** `pnpm dev` – legt beim ersten Start die lokale DB in `.pgdata/` an, migriert und befüllt sie mit erfundenen Testdaten. App: http://localhost:3000
3. **Anmelden:** Es gibt kein Passwort, nur Einladungslink + Passkey. Bei laufendem `pnpm dev` in einem zweiten Terminal einen Link erzeugen:

   ```bash
   pnpm auth:invite --tenant muster-maler --email aadmin@example.test
   ```

   Ohne `.env` die Datenbank davor angeben, z. B. in Bash `MIGRATION_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/postgres pnpm auth:invite …`.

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

### Demo-Daten (zum Durchklicken)

Der Seed enthält nur Konten und wenige Baustellen. Für echte Abläufe gibt es Demo-Daten im Betrieb `muster-maler`
(alles erfunden): 15 weitere Mitarbeitende, 10 Kunden, 13 Baustellen (laufend, geplant, abgeschlossen),
11 Meldungen (offen/erledigt, teils mit Foto und Antwort des Büros), 5 Aushänge, Führerscheinkontrollen in allen
Zuständen (offen, erinnert, überfällig, abgelehnt, eingereicht mit Fotos, geprüft, läuft bald ab, Klasse fehlt)
Unterweisungen (offen, überfällig, Gespräch offen, unterschrieben) und einen zurückgehaltenen WinWorker-Import. Termine sind relativ zum Ladetag.

```bash
pnpm dev --demo   # beim Start laden (idempotent, auch bei vorhandener DB)
pnpm db:demo      # in ein laufendes `pnpm dev` laden
```

Gut zum Ausprobieren: `aoffice@example.test` (Büro: Meldungen, Führerschein prüfen), `aadmin@example.test`
(zurückgehaltener Import), `aworker1@example.test` (Baustelle: eigene Meldungen, Führerschein fotografieren).
Die Demo-Mitarbeitenden heißen z. B. `jonas.becker@example.test`. Fotos liegen in `apps/web/.storage/`.

### WinWorker-Sync lokal

```bash
pnpm dev --sync   # Sync mit Mock-Daten alle 5 Minuten, Hintergrund-Jobs an
pnpm dev:sync     # ein Lauf gegen ein laufendes `pnpm dev`
```

Einrichtung für Testserver und Büro: [docs/winworker-sync.md](docs/winworker-sync.md).

### Neu anfangen

`pnpm dev` beenden, `.pgdata/` (und für Fotos `apps/web/.storage/`) löschen, `pnpm dev` erneut starten – DB wird frisch migriert und befüllt.

**Port 3000 oder 54329 belegt (`EADDRINUSE`)?** Dann läuft noch ein alter Dev-Server. Prozess finden und beenden, z. B. unter Windows:

```powershell
Get-NetTCPConnection -LocalPort 3000,54329 -State Listen | Select-Object LocalPort, OwningProcess
taskkill /T /F /PID <OwningProcess>
```
