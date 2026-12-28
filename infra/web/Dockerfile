# syntax=docker/dockerfile:1
# Images der Next.js-App. Build-Kontext ist das Repo-Root:
#   docker build -f infra/web/Dockerfile .
# Ziele: "runtime" (App), "migrate" (Einmal-Job: Migrationen und Betreiber-Skripte mit Owner-Rolle)
# und "demo" (Demo-Daten laden, nie in der Produktion).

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

FROM deps AS install
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline

# App bauen. output "standalone" (apps/web/next.config.ts) legt den Server samt verfolgten
# Abhängigkeiten nach apps/web/.next/standalone.
FROM install AS build
RUN pnpm --filter @malerhub/web build

# Migrationen und Betreiber-Skripte (infra/scripts/tool.sh) zu je einer Datei bündeln:
# kein tsx, kein node_modules im Image. PGlite lädt packages/db/src/admin.ts nur bei Bedarf.
FROM install AS tools
RUN pnpm exec esbuild \
      packages/db/scripts/migrate.ts packages/db/scripts/import-key.ts packages/db/scripts/module.ts \
      packages/auth/scripts/create-invite.ts packages/auth/scripts/configure-entra.ts \
      packages/auth/scripts/operator.ts \
      --bundle --platform=node --target=node22 --format=esm --log-level=warning \
      --outdir=/tools/scripts --entry-names='[name]' --out-extension:.js=.mjs \
      '--external:@electric-sql/*' '--external:drizzle-orm/pglite*' \
 && cp -r packages/db/migrations /tools/migrations

# Nur für Instanzen mit Demo-Daten (Profil "demo" in infra/compose.yaml). Bewusst nicht in "migrate",
# damit das Produktions-Image keine Demo-Daten kennt.
FROM install AS demo
RUN install -d -o node -g node -m 700 /var/lib/malerhub/fotos
WORKDIR /repo/packages/db
USER node
CMD ["/repo/node_modules/.bin/tsx", "scripts/demo.ts"]

# Einmal-Job. Die Migrationen liegen neben scripts/ (admin.ts sucht sie unter ../migrations).
FROM ${NODE_IMAGE} AS migrate
ENV NODE_ENV=production
COPY --from=tools --chown=root:root /tools /tools
WORKDIR /tools
USER node
CMD ["node", "scripts/migrate.mjs"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app/apps/web
COPY --from=build --chown=root:root /repo/apps/web/.next/standalone /app
COPY --from=build --chown=root:root /repo/apps/web/.next/static .next/static
COPY --from=build --chown=root:root /repo/apps/web/public public
# Fotospeicher (Volume, Container sonst read_only): nur für node les- und schreibbar.
RUN install -d -o node -g node -m 700 /var/lib/malerhub/fotos
# Commit des Stands (deploy.sh), sichtbar in /api/health. Weit unten, damit der Build-Cache davor gültig bleibt.
ARG MALERHUB_COMMIT=
ENV APP_VERSION=${MALERHUB_COMMIT}
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
