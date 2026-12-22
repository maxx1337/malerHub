# 0001 Monorepo mit pnpm workspaces

**Status:** angenommen (2026-12-13)

**Kontext:** Web-App, DB-Schicht, gemeinsamer Code und ein Sync-Dienst fürs Büro teilen Typen und Schema.

**Entscheidung:** Ein Repo, pnpm workspaces: `apps/web`, `packages/db`, `packages/auth`, `packages/shared`, `packages/sync-winworker`. Pakete werden als TypeScript-Quellen konsumiert (kein Build-Schritt pro Paket); Next.js transpiliert sie (`transpilePackages`).

**Folgen:** Ein Lockfile, eine CI. Ein Build-Tool wie Turborepo erst, wenn Laufzeiten es nötig machen.
