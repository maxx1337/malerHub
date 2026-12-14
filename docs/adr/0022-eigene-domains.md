# 0022 Eigene Adresse pro Betrieb (Custom Domain)

**Status:** angenommen (2026-12-14). Ergänzt [0014](0014-anmeldung.md), [0018](0018-backups-pgbackrest.md) (Caddy), [0021](0021-betreiber-oberflaeche.md).

**Kontext:** Betriebe sollen die App unter eigener Adresse nutzen können (z. B. `app.betrieb.de` statt der gemeinsamen Adresse). Dafür braucht es: Zuordnung Host → Betrieb, Nachweis, dass der Betrieb die Domain kontrolliert, automatische TLS-Zertifikate und eine Anmeldung, die zur Domain passt. Passkeys (WebAuthn) sind an eine **RP-ID** (Domain) gebunden, Cookies an den Host.

**Entscheidung:**
- **Tabelle `tenant_domains`** (eine Adresse pro Betrieb, Hostname global eindeutig). Pflege nur durch den Betreiber (Betreiber-Oberfläche, Rolle `operator_service`, Audit im Betrieb). Lesen: `auth_service` (Host-Zuordnung, ohne Mandanten-Kontext), App und Jobs nur die eigene (für Links), ohne Prüfwert.
- **Nachweis per DNS-TXT:** Der Betrieb legt `CNAME <host> → <App-Host>` und `TXT _malerhub-verify.<host> = <zufälliger Wert>` an; der Betreiber klickt „DNS prüfen“. Erst dann gilt die Domain (`verified_at`). Ändern setzt die Bestätigung zurück.
- **TLS: Caddy on-demand TLS** mit Ask-Endpunkt (`/api/tls/ask?domain=…`, nur intern, von außen gesperrt). Zertifikat beim ersten Aufruf und nur für bestätigte Domains (Let's Encrypt/ZeroSSL, kostenlos). Unbekannte Namen scheitern beim TLS-Handshake.
- **Anmeldung pro Domain:** Eigene Better-Auth-Instanz je bestätigter Domain (`baseURL` = eigene Adresse, im Speicher gehalten, Zuordnung 1 min gecacht). Passkeys haben dort die RP-ID der eigenen Domain, Cookies sind Host-Cookies. Auf einer eigenen Adresse bekommen **nur Personen dieses Betriebs** eine Sitzung (Hook bei Sitzungsanlage und Prüfung in `getCurrentUser`). Fremde Hosts: keine Anmeldung (404).
- **Links** (Einladungen, E-Mails der Jobs) zeigen auf die bestätigte eigene Adresse (`tenantAppUrl`), sonst auf `APP_URL`.

**Verworfen:**
- *WebAuthn Related Origin Requests* (eine RP-ID für alle Domains über `/.well-known/webauthn`): Browser müssen nur **5 verschiedene Domain-Labels** unterstützen, Firefox-Unterstützung unklar – skaliert nicht für viele Betriebe.
- *Better Auth `baseURL.allowedHosts`*: nur feste Liste in der Konfiguration, keine Domains aus der Datenbank.
- *Cloudflare for SaaS*: wäre die Alternative zu Caddy on-demand, falls die App hinter Cloudflare läuft (Kosten ab 100 Hostnamen). Zuordnung, Nachweis und Anmeldung bleiben dann gleich, nur der TLS-Teil wechselt.

**Folgen:**
- **Passkeys gelten nur auf der Domain, auf der sie entstanden sind.** Wechselt ein Betrieb auf eine eigene Adresse (oder zurück), braucht jede Person einen neuen Einladungslink. Microsoft-Anmeldung braucht eine zusätzliche Umleitungs-URI in der App-Registrierung (zeigt die Betreiber-Oberfläche).
- Apex-Domains (`betrieb.de` ohne Subdomain) können keinen CNAME haben: dann A/AAAA auf den Server (oder Subdomain nutzen).
- Let's-Encrypt-Limits (u. a. 50 Zertifikate pro registrierter Domain und Woche) sind bei einer Adresse pro Betrieb unkritisch.
