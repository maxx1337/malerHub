# syntax=docker/dockerfile:1
# Image der Next.js-App. Build-Kontext ist das Repo-Root:
#   docker build -f infra/web/Dockerfile .
# Ziele: "runtime" (App) und "migrate" (einmalig: Migrationen mit Owner-Rolle).

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Abhängigkeiten nur aus dem Lockfile laden (gut cachebar).
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --frozen-lockfile

FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline
# Next.js wertet beim Build Seiten aus, die die Server-Env prüfen (z. B. auth() vor headers()).
# Nur Platzhalter, nicht im Image gespeichert, keine Verbindung beim Build; zur Laufzeit setzt
# Compose die echten Werte (Server-Env wird zur Laufzeit gelesen, nicht eingebettet).
RUN DATABASE_URL=postgres://build:build@127.0.0.1:1/build \
    APP_URL=https://build.invalid \
    BETTER_AUTH_SECRET=build-placeholder-not-used-at-runtime-000000 \
    pnpm --filter @malerhub/web build

# Einmal-Job für Migrationen (braucht tsx + Migrationsdateien, nicht Teil der App).
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /repo/packages/db
USER node
# Ohne pnpm/corepack zur Laufzeit (kein Netz im DB-Netz nötig).
CMD ["/repo/node_modules/.bin/tsx", "scripts/migrate.ts"]

# Entwicklungsabhängigkeiten entfernen. Die App läuft im gebauten Workspace, weil Next.js
# externe Pakete (z. B. postgres) über Symlinks in .next/node_modules relativ dazu auflöst.
FROM build AS prune
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    CI=true pnpm install --prod --frozen-lockfile --offline \
 && rm -rf apps/web/.next/cache

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
COPY --from=prune --chown=root:root /repo /app
WORKDIR /app/apps/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node_modules/.bin/next", "start"]
