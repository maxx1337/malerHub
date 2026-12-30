# Caddy mit der Erweiterung für Labels. Selbst gebaut, weil das fertige Image Sicherheitsupdates von Caddy erst Monate
# später bekommt. "malerhub maintenance" baut es wöchentlich neu.
FROM caddy:2-builder-alpine AS build
RUN xcaddy build --with github.com/lucaslorentz/caddy-docker-proxy/v2@v2.13.1

FROM caddy:2-alpine
COPY --from=build /usr/bin/caddy /usr/bin/caddy
CMD ["caddy", "docker-proxy"]
