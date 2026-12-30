# syntax=docker/dockerfile:1
# Ein Image für App, Startvorbereitung (setup), Provider-Skripte und Demo-Daten, dazu ein kleines für das Backup
# (--target backup). Normalerweise baut sie "malerhub build".
# Build-Kontext ist das Repo-Root: docker build -f server/Dockerfile .
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
# Abhängigkeiten nur aus dem Lockfile laden (gut cachebar).
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --frozen-lockfile
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline
RUN pnpm --filter @malerhub/web build
# Skripte zu je einer Datei bündeln. Die Migrationen liegen neben scripts/ (packages/db/src/admin.ts sucht sie dort).
RUN pnpm exec esbuild \
      packages/auth/scripts/setup.ts packages/auth/scripts/operator.ts packages/auth/scripts/create-invite.ts \
      packages/auth/scripts/configure-entra.ts packages/db/scripts/import-key.ts packages/db/scripts/module.ts \
      packages/db/scripts/demo.ts \
      --bundle --platform=node --target=node22 --format=esm --log-level=warning \
      --outdir=/tools/scripts --entry-names='[name]' --out-extension:.js=.mjs \
      '--external:@electric-sql/*' '--external:drizzle-orm/pglite*' \
 && cp -r packages/db/migrations packages/db/demo-fotos /tools/

FROM postgres:17-alpine AS backup
RUN apk add --no-cache restic jq tzdata
COPY server/backup.sh /usr/local/bin/backup.sh
ENTRYPOINT ["backup.sh"]

FROM ${NODE_IMAGE}
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app/apps/web
COPY --from=build --chown=root:root /repo/apps/web/.next/standalone /app
COPY --from=build --chown=root:root /repo/apps/web/.next/static .next/static
COPY --from=build --chown=root:root /repo/apps/web/public public
COPY --from=build --chown=root:root /tools /tools
# Fotospeicher (Volume, Container sonst schreibgeschützt): nur für node les- und schreibbar.
RUN install -d -o node -g node -m 700 /var/lib/malerhub/fotos
# Commit des Stands, sichtbar in /api/health. Weit unten, damit der Build-Cache davor gültig bleibt.
ARG MALERHUB_COMMIT=
ENV APP_VERSION=${MALERHUB_COMMIT}
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
