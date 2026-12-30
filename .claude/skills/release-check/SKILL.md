---
name: release-check
description: Vor einem Release oder Deployment von MalerHub alles prüfen – Tests, Lint, Typecheck, Sicherheits-Header, Abhängigkeiten, Migrationen, Backup-Restore-Test und Changelog. Nutzen vor jedem Merge auf main mit Deployment und vor jedem Produktions-Release.
---

# Release-Check

Ergebnis als Liste mit ✓/✗ und Belegen (Befehlsausgabe) berichten. Nichts als bestanden melden, was nicht gelaufen ist.

1. **Sauberer Stand:** `git status` leer, Branch aktuell mit `main`.
2. **Lint/Format:** `pnpm lint`
3. **Typen:** `pnpm typecheck`
4. **Tests:** `pnpm test`; DB gegen echtes Postgres (`pnpm test:pg` mit `TEST_DATABASE_URL`) oder grüner CI-Job „postgres“.
5. **E2E:** `pnpm e2e` (Android-Viewport).
6. **Migrationen:** `pnpm db:generate` erzeugt nichts Neues; neue Migrationen gelesen; kein Datenverlust ohne Freigabe; Migration auf Staging angewendet (auf dem Server `malerhub deploy staging [branch]`, docs/server.md#neuen-stand-ausliefern).
7. **Sicherheits-Header:** auf Staging prüfen (`curl -sI https://<host>/`): CSP, HSTS (Caddy), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, kein `X-Powered-By`.
8. **Abhängigkeiten:** `pnpm audit --prod --audit-level high`; offene Renovate-PRs mit Sicherheitsbezug gemergt.
9. **Secrets:** keine Secrets im Diff (`git diff main... | grep -iE "secret|password|token|key="`); `.env.example` aktuell.
10. **Datenschutz:** keine Personendaten in neuen Logs; Löschfristen/Jobs für neue Daten vorhanden.
11. **Backup-Restore-Test:** auf dem Server in `/srv/malerhub/app` meldet `docker compose exec backup backup.sh test` „Probe-Wiederherstellung erfolgreich“ (Ausgabe zitieren). Sonst kein Release. `malerhub deploy app` verlangt zusätzlich ein frisches Backup. Bei Änderungen in `server/`: CI-Workflows „Server“ und, falls gelaufen, „Server-Verschlüsselung“ grün.
12. **Changelog:** `CHANGELOG.md` ergänzt (Was ist neu, was ändert sich für Büro/Baustelle, Migrationen).
13. **Doku:** AGENTS.md, docs/ und Skills aktuell.
