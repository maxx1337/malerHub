# Security

## Mandantentrennung (zwei Schichten, beide Pflicht)

1. **App-Autorisierung:** zentral in `@malerhub/auth` (`PERMISSIONS`, `authorize`, `can`, `assignableRoles`). In der App: `requireUser()` / `requirePermission()` (`apps/web/src/server/session.ts`) vor jedem Zugriff, danach `db().withTenant(ctx, …)`.
2. **Postgres-RLS** ([ADR 0005](adr/0005-rls-zusaetzlich.md)).

### Datenbank-Rollen

| Rolle | Zweck |
|---|---|
| `app_user` | NOLOGIN-Gruppenrolle, Träger der Policies und `GRANT`s der App. Kein Superuser, kein `BYPASSRLS`. Angelegt in Migration 0000. |
| `app_login` | Login-Rolle der App, kein Superuser, kein `BYPASSRLS`. Steht in `DATABASE_URL`. Mitglied der NOLOGIN-Rollen dieser Tabelle **ohne INHERIT**, nicht von `postgres`: Rechte gibt es erst nach `SET ROLE` (`withTenant`, `withAuthService`, …). `statement_timeout` 30 s. |
| `auth_service` | NOLOGIN-Gruppenrolle der Anmeldeschicht (Better Auth, [ADR 0014](adr/0014-anmeldung.md)). Ohne Mandanten-Kontext, aber nur Anmelde-Tabellen und wenige Spalten von `users`/`tenants`. Angelegt in Migration 0003. Die Login-Rolle der App braucht `GRANT auth_service TO app_login`. |
| `import_service` | NOLOGIN-Gruppenrolle der Import-API ([ADR 0016](adr/0016-import-api.md)). Findet den API-Schlüssel (Hash) ohne Mandanten-Kontext, arbeitet danach nur im Mandanten des Schlüssels auf `import_runs`/`import_staging_rows`. Angelegt in Migration 0009. Die Login-Rolle der App braucht `GRANT import_service TO app_login`. |
| `job_service` | NOLOGIN-Gruppenrolle der Hintergrund-Jobs ([ADR 0019](adr/0019-hintergrund-jobs.md)). Arbeitet immer pro Mandant (`app.tenant_id`), nur nötige Spalten. Einzige Rolle, die Push-Abos anderer Personen lesen darf und die WinWorker-Tabellen (`customers`, `sites`, `employees`, `site_*`) schreibt (Übernahme aus dem Staging, ADR 0024). Angelegt in Migration 0014. Einzige Nutzung außerhalb der Jobs: Lesehäkchen (`server/read-receipts.ts`, nur lesend, nur Anzahlen, ADR 0043). |
| `job_queue` | NOLOGIN-Rolle, besitzt die pg-boss-Tabellen (Schema `pgboss`), kein Zugriff auf Fachdaten. Angelegt in Migration 0014. Die Login-Rolle braucht `job_service` und `job_queue`. |
| `operator_service` | NOLOGIN-Gruppenrolle der Provider-Oberfläche ([ADR 0021](adr/0021-betreiber-oberflaeche.md)). Mandantenübergreifend nur Stammdaten: Betriebe (ohne Löschen), Module, Import-Schlüssel (ohne Hash), Entra (Secret nur schreiben), **nur Admins** eines Betriebs, Einladungen für Admins, Audit nur anhängen. Keine Fachdaten, keine Anmeldedaten der Betriebe. `app.user_id` = Provider-ID. Angelegt in Migration 0020. |
| `postgres` | Superuser, besitzt Datenbank und Tabellen. Nur für Rollen, Migrationen, Provider-Skripte und `pg_dump` (`MIGRATION_DATABASE_URL`), nie in der App ([ADR 0039](adr/0039-einfacher-server.md)). |

Auf dem Server legt der Dienst `setup` (`packages/auth/src/server-setup.ts`) vor jedem Start der App die Rollen an und setzt ihre Rechte zurück, danach laufen die Migrationen. `server/test.sh` prüft, dass `app_login` ohne `SET ROLE` keine Rechte und keine Sonderrechte hat.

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

Freischaltbare Rechte ([ADR 0031](adr/0031-konfigurierbare-rechte.md)): Policies für Rechte aus `GRANTABLE_PERMISSIONS` nutzen `permitted("<recht>", ...<Standard-Rollen>)` statt `roleIn(...)`. Das ergibt `(roleIn(...) or app_has_grant('<recht>'))`; `app_has_grant` (`STABLE`, `SECURITY INVOKER`) liest `role_permissions`/`user_permissions` unter RLS und gilt nur für `management`/`worker`. Die App bekommt dieselbe Liste über `app_permission_grants()` beim Laden der Sitzung (`ctx.grants`) und prüft in `can()` erneut die Obergrenze. Nie freischaltbar: `audit.view`, `users.*`, `invitations.create`, `imports.manage`, `permissions.manage`, `sites.view`.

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

## Anmeldung ([ADR 0014](adr/0014-anmeldung.md))

- Passkeys (WebAuthn), kein Passwort. Better Auth unter `/api/auth`, Daten in unserer Postgres.
- Die Import-API greift nur über `@malerhub/db/import` (`importDb().isValidKey/receive`, Rolle `import_service`) zu; nur `apps/web/src/server/db.ts` darf das importieren (Biome). Schlüsselformat/Hash: `@malerhub/shared/import-key`.
- Better Auth greift nur über `@malerhub/db/auth` (`withAuthService`, Rolle `auth_service`) zu; nur `apps/web/src/server/db.ts` darf das importieren (Biome).
- Einladungslink: 256-Bit-Token, nur SHA-256-Hash gespeichert, 24 h, einmalig, Token im URL-Fragment (nie in Server-Logs). Einlösen über signiertes httpOnly-Cookie (`SameSite=Strict`, 15 min).
- Sitzung: signiertes Cookie (`malerhub.session_token`, in Produktion `Secure`), 30 Tage. Bei jeder Anfrage prüft `tenantContextFromSession` unter RLS, dass Person und Betrieb aktiv sind.
- Abgeschaltet: Passwort-, Profil-, E-Mail- und Konto-Verknüpfungs-Endpunkte. Telemetrie von Better Auth aus. Logger gibt nur Meldungstexte aus, keine Objekte.
- Microsoft (Entra) pro Betrieb ([ADR 0015](adr/0015-entra-pro-betrieb.md)): nur das eigene Verzeichnis (`tid`/Aussteller), PKCE, Nonce, State-Cookie; Zuordnung nur zu bestehenden Personen im Betrieb (erst E-Mail, dann `oid`), Gastkonten nicht per E-Mail; keine Microsoft-Tokens gespeichert.
- `BETTER_AUTH_SECRET` (mind. 32 Zeichen) ist in Produktion Pflicht; `APP_URL` bestimmt Passkey-Domain und Cookie-Herkunft.

## HTTP

- Sicherheits-Header in `apps/web/next.config.ts`, CSP im Proxy (CSP, `nosniff`, `frame-ancestors 'none'`, Referrer-Policy, Permissions-Policy: Kamera und Mikrofon nur für die App selbst, Standort nein). E2E prüft die Header. Ausnahme `/lernpaket` (unten).
- HSTS (2 Jahre, ohne `includeSubDomains` und `preload`) setzt Caddy (`server/proxy/Caddyfile`). `server/test.sh` prüft HSTS, CSP und die Umleitung von HTTP auf HTTPS.
- CSP mit Nonce pro Anfrage (`apps/web/src/proxy.ts`, `lib/csp.ts`): Skripte ohne `'unsafe-inline'`. Alle Seiten werden pro Anfrage gerendert (`connection()` im Root-Layout). `style-src` behält `'unsafe-inline'` (React-`style`-Attribute, `offline.html`). Die gespeicherte Offline-Erfassungsseite behält ihren Nonce samt Header.
- Rate Limiting auf Auth-Endpunkten: Better Auth (Speicher, in Produktion an; Einladung starten: 10 pro 5 min). Import-API (`/api/import/winworker/v1`): 120/min je IP (IPv6 je /64), 60/min je Schlüssel, Body max. 1 MB (Speicher, pro Instanz). Foto-Uploads (`/api/meldungen`, `/api/fuehrerschein/fotos`, `/api/aushaenge`): 60 je Person in 10 Minuten zusammen (nur Uploads mit Foto, keine Wiederholungen), danach 429 mit `Retry-After`; die Outbox pausiert und wiederholt später (Speicher, pro Instanz).
- Spracheingabe (`/api/meldungen/sprache`, ADR 0042): nur angemeldet und mit Modul Meldungen, nur `audio/webm|mp4|ogg`, höchstens 8 MB, 30 Aufnahmen je Person in 10 Minuten (Speicher, pro Instanz). `TRANSCRIPTION_API_KEY` bleibt auf dem Server, ins Log kommt nur die Fehlerart.
- Service Worker (`/sw.js`): `Cache-Control: no-cache`, speichert keine Seiten/API-Antworten; einzige Ausnahme ist die Erfassungsseite `/meldungen/neu` ohne Serverdaten ([ADR 0026](adr/0026-offline-erfassung.md)). Push-Klicks öffnen nur Pfade der eigenen App.

## PWA und Push ([ADR 0017](adr/0017-pwa-offline-push.md))

- Push-Abos: Server sendet nur an bekannte Push-Dienste (`isAllowedPushEndpoint`, HTTPS, ohne Port/Benutzerinfo) – verhindert, dass ein manipuliertes Abo den Server interne Adressen aufrufen lässt (SSRF). Fehler werden nur mit Statuscode geloggt (Endpunkt = Gerätekennung).
- VAPID-Schlüssel nur per Env (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), alle drei oder keiner. Schlüsselwechsel macht alle Abos ungültig (Nutzer müssen neu einschalten).
- Outbox-Uploads: `Idempotency-Key` (UUID) + `X-Outbox-Owner`; Endpunkte prüfen mit `checkOutboxRequest`, dass das Foto zur angemeldeten Person gehört (409 sonst), und speichern den Key eindeutig. Die Outbox fragt die angemeldete Person über `GET /api/outbox/owner` ab (nur die eigene ID, `no-store`) und sendet und zählt nur deren Einträge; Einträge anderer Personen auf demselben Handy bleiben liegen, bis diese wieder angemeldet ist; nach 30 Tagen gelten sie als verwaist, werden als fehlgeschlagen markiert (nicht gesendet) und können unter „Dieses Handy“ gelöscht werden. Abmelden löscht bewusst alle wartenden Einträge des Handys, auch die anderer Anmeldungen (Datensparsamkeit, z. B. vor Weitergabe eines Firmenhandys); die Warnung davor sagt das ausdrücklich. Upload-Endpunkte verwenden 409 nur für „gehört zu einer anderen Anmeldung“, weil die Outbox bei 409 pausiert.

## Öffentliche Adressen für Name und Symbol ([ADR 0034](adr/0034-erscheinungsbild.md))

- Ohne Anmeldung erreichbar, weil Startbildschirm, Anmeldeseite und Manifest (Chrome sendet keine Cookies) sie brauchen: `/api/branding/<publicId>/<version>/<datei>` und `/manifest.webmanifest?b=<publicId>`. Sie geben nur Anzeige- und Kurzname, Symbol und Logo preis, nie Kontaktdaten, Betriebs-ID oder Personendaten.
- Die Akzentfarbe steht als CSS im Seitenkopf. Sie wird beim Speichern, in der Datenbank (CHECK) und vor der Ausgabe (`accentCss`) auf `#rrggbb` geprüft, freie CSS-Eingaben gibt es nicht.
- `publicId` ist eine zufällige UUID. Ausgeliefert wird nur die aktuelle Version; die Bilder sind serverseitig neu erzeugte PNGs (kein SVG, keine Metadaten der Vorlage).
- `POST /invite/start` nennt zusätzlich Name, Farben und Bilder des Betriebs, nur mit gültigem Einladungs-Token (Rate Limit wie bisher).
- Benachrichtigungen laden das Symbol nur von der eigenen Adresse (`sw.js` verwirft fremde URLs).

## Fotos ([ADR 0019](adr/0019-hintergrund-jobs.md))

- Speicher nie öffentlich. Abruf nur über `/api/fuehrerschein/fotos/<id>` mit signierter URL (HMAC-SHA256 über Pfad + Ablauf, 120 s, Schlüssel per HKDF aus `BETTER_AUTH_SECRET`) **und** Sitzung + `license.review`; Antwort `no-store`. Meldungsfotos ebenso über `/api/meldungen/fotos/<id>` (Sitzung + Recht auf die Meldung per RLS: eigene, sonst `reports.view`). Bilder der Aushänge über `/api/aushaenge/fotos/<Bild-ID>` (Sitzung, Modul, gültiger Aushang im eigenen Betrieb); die ID wechselt mit jedem Bild.
- Bilder der Aushänge werden auf dem Server ganz dekodiert und ohne Metadaten neu erzeugt (`server/jpeg-upload.ts`).
- Upload nur JPEG (Magic Bytes), max. 10 MB, Speicherschlüssel serverseitig erzeugt (keine Dateinamen vom Client).
- Lokaler Speicher: Dateien 0600, Ordner 0700. S3: Zugangsdaten nur per Env.
- **Führerscheinfotos liegen nur verschlüsselt im Speicher** (lokal und S3): AES-256-GCM, Schlüssel per HKDF (eigener Zweck) aus `DATA_ENCRYPTION_KEY`, Betriebs-ID und Speicherschlüssel als AAD (`packages/shared/src/photo-crypto.ts`, Zugriff nur über `modules/license-check/photo-store.ts`). Ohne Schlüssel nimmt die App keine Fotos an (503, das Foto bleibt in der Outbox) und eine Instanz ohne `DATA_ENCRYPTION_KEY` startet nicht (`server/compose.yaml`). Schützt vor Zugriff auf Datenträger, Bucket und Bucket-Zugangsdaten, **nicht** vor einem Einbruch in den laufenden App-Server (dort liegt der Schlüssel). Meldungsfotos, Aushänge und Lernpakete sind nicht verschlüsselt; bei einem Wechsel auf S3 Meldungsfotos mitverschlüsseln.
- **Schlüsselwechsel** ohne zweiten Schlüssel: vorher offene Führerscheinfotos prüfen, nicht lesbare danach ablehnen (die Person fotografiert neu), Microsoft-Secrets neu eintragen.

## Lernpakete ([ADR 0035](adr/0035-sicherheitsunterweisung.md))

SCORM-Pakete sind fremder Programmcode. Schutz in Schichten:

- **Rahmen:** `iframe sandbox="allow-scripts"` ohne `allow-same-origin`. Das Paket hat keinen eigenen Ursprung, also keine Cookies, keinen Speicher und keinen Zugriff auf die App.
- **Antwort von `/lernpaket/<schlüssel>/…`:** eigene CSP mit `sandbox allow-scripts` und Quellen nur unter diesem Pfad. Verbindungen nach außen und zur App sind gesperrt, auch beim direkten Aufruf. Deshalb dort kein `X-Frame-Options` und kein `frame-ancestors`: Pakete rahmen sich selbst, und ein Rahmen ohne Ursprung gilt nie als „self“. Fremdes Einbetten zeigt nur den Kurs, ohne Anmeldung und ohne Rückmeldung.
- **Schlüssel im Pfad:** HMAC über Betrieb und Paket, höchstens vier Stunden gültig. Ausgabe nur auf Seiten nach Anmeldung, Zuweisung bzw. Recht. `Access-Control-Allow-Origin: *` ist nötig (leerer Ursprung) und gibt ohne Schlüssel nichts frei.
- **Rückmeldung** per `postMessage`: angenommen nur vom eigenen Rahmen, Inhalt geprüft, wirkt nur auf die eigene Zuweisung. Sie ist fälschbar, siehe ADR.
- **Upload** nur mit `training.manage`: 150 MB, in Teilen zu 4 MB. Geprüft werden Anzahl und entpackte Größe (gegen Zip-Bomben, ohne den Angaben im Archiv zu trauen), Pfade und Dateitypen. Entpackt wird nacheinander, ausgeliefert mit festem Dateityp und `nosniff`.
- Richtige Antworten des eigenen Quiz verlassen den Server nie. Unterschriften werden als PNG neu erzeugt.

## Secrets

- Nie im Repo. `.env.example` pflegen. Umgebungsvariablen zentral geprüft (`packages/shared/src/env.ts`); Fehlermeldungen nennen nur Namen, nie Werte.
- Sensible Felder AES-256-GCM-verschlüsselt (`packages/auth/src/secret-box.ts`), Schlüssel `DATA_ENCRYPTION_KEY` nur aus Env, Betriebs-ID als AAD. Bisher: Entra-Client-Secrets. Aus demselben Schlüssel abgeleitet: Führerscheinfotos (oben, „Fotos“).

## Abhängigkeiten

- Renovate (`renovate.json`), `pnpm audit --prod` in CI.

## Betrieb

Übersicht aller Maßnahmen auf dem Server: [server.md, „Absicherung“](server.md#absicherung). Die Grundsätze:

- **Ganze Platte verschlüsselt** (LUKS, außer `/boot`), Freigabe beim Start nur durch den eigenen Tang-Server ([ADR 0040](adr/0040-ganze-platte-verschluesseln.md)). Das schützt kopierte Snapshots, Backups des Hosters und ausgemusterte Datenträger, **nicht** gegen einen Einbruch in den laufenden Server.
- **In die Produktion kommen nur Stände von `main` mit grüner CI,** auch bei der Erstinstallation. Der Server holt und baut sie selbst, GitHub hat keinen Zugang zum Server ([ADR 0039](adr/0039-einfacher-server.md)). Einzige Ausnahme: `SKIP_CI=1` überspringt im Notfall die Abfrage der CI, nicht die Prüfung auf `main`.
- **Von außen nur 22, 80 und 443,** für IPv4 und IPv6. Die Firewall greift vor den Regeln von Docker, damit auch versehentlich veröffentlichte Ports zu bleiben. SSH nur mit Schlüssel, fail2ban, Sicherheitsupdates von selbst, Protokolle mit IP-Adressen höchstens 14 Tage (`server/cloud-init.yaml`).
- **Postgres ohne Port nach außen,** im internen Netz seiner Instanz. Jede Instanz hat eigene Passwörter, Netze und Daten, außerhalb der Produktion nur Demo-Daten ([ADR 0041](adr/0041-instanz-je-compose-datei.md)).
- **Container** mit `no-new-privileges`, die App ohne Capabilities und mit schreibgeschütztem Dateisystem. Caddy erreicht Docker nur über einen Filter.
- **Backups** verschlüsselt der Server, bevor sie ihn verlassen ([backup.md](backup.md)).

## Eigene Adressen der Betriebe ([ADR 0022](adr/0022-eigene-domains.md))

- Gilt erst nach DNS-TXT-Nachweis; Caddy holt Zertifikate nur für bestätigte Domains (Ask-Endpunkt, von außen gesperrt).
- Eigene Anmeldung je Domain: Passkeys (RP-ID) und Cookies gelten nur dort; Sitzungen nur für Personen des Betriebs, dem die Domain gehört.

## Provider-Oberfläche ([ADR 0021](adr/0021-betreiber-oberflaeche.md))

- Nur unter `OPERATOR_URL` (eigener Host). `apps/web/src/proxy.ts` liefert `/provider` und `/api/provider` nur dort aus und dort nichts anderes; `getOperator()` prüft den Host zusätzlich.
- Eigene Konten (`operators`), nie über die Oberfläche angelegt oder gesperrt: Das erste legt `malerhub new` an, weitere `docker compose run --rm tool operator` (lokal `pnpm auth:operator`); Anmeldung nur per Passkey (zweite Better-Auth-Instanz, Cookie-Präfix `malerhub-op`), Sitzung 8 h ohne Verlängerung.
- Datenzugriff nur über `operatorDb()` (`@malerhub/db/operator`, Biome-Sperre außerhalb `server/db.ts`). Jede Änderung schreibt ins Audit-Log des Betriebs (`by: "operator"`, `operatorId`), sichtbar für dessen Admin.
- Übersicht ([ADR 0033](adr/0033-betreiber-uebersicht.md)): Jobs über pg-boss nur als Anzahlen, Zustand und Zeitpunkte (nie `data`/`output`, dort stehen Fehlertexte); „Ausführen“ nur für Queues der App. Sync-Läufe: `import_runs` lesen je Betrieb ohne `run_id`, Zeilen (`import_staging_rows`) nie. System: Einstellungen nur als Ja/Nein.
