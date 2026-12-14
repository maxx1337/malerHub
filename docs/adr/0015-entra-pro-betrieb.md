# 0015 Microsoft-Anmeldung (Entra) pro Betrieb

**Status:** angenommen (2026-12-14). Ergänzt [0014](0014-anmeldung.md).

**Kontext:** Büro und Geschäftsführung nutzen teils Microsoft 365. Jeder Betrieb hat ein eigenes Entra-Verzeichnis; die App-Registrierung übernimmt zunächst der Betreiber, später ggf. der Betrieb selbst. Die Anbindung ist optional. Better Auth bietet Microsoft nur als globalen Anbieter (eine App für alle); das SSO-Plugin könnte Anbieter pro Organisation, bringt aber SAML-Abhängigkeiten und das Organization-Plugin mit, das wir nicht nutzen (ADR 0014).

**Entscheidung:**
- **Eigenes kleines Plugin** (`packages/auth/src/entra.ts`) auf Bausteinen von Better Auth: Microsoft-Anbieter, State-Cookie mit PKCE, Nonce, ID-Token-Prüfung. Endpunkte: `POST /api/auth/entra/start` (`{ tenantSlug }` → Anmelde-URL) und `GET /api/auth/entra/callback`.
- **Konfiguration pro Betrieb** in `entra_configs` (Verzeichnis-ID, Client-ID, Client-Secret, aktiv). Das Secret ist mit AES-256-GCM verschlüsselt (`DATA_ENCRYPTION_KEY`, Betriebs-ID als AAD) – ohne Schlüssel ist Entra aus. Einrichten nur durch den Betreiber: `pnpm auth:entra` (Secret nur über die Umgebungsvariable `ENTRA_CLIENT_SECRET`, nie als Argument).
- **Nur das eigene Verzeichnis:** Aussteller und `tid` müssen zur Konfiguration passen; Single-Tenant-Endpunkt, kein `common`.
- **Zuordnung:** Erstanmeldung über die E-Mail, die das Büro in MalerHub eingetragen hat (eindeutig, aktiver Zugang, nur im Betrieb), danach nur über `oid` (`accounts.account_id = <Verzeichnis-ID>:<oid>`). Gastkonten und Personen, die schon ein Microsoft-Konto haben, werden nicht (erneut) über die E-Mail verknüpft. „Zugang zurücksetzen“ löst die Verknüpfung (Admin/Büro, Büro nie bei Admins). Das Plugin legt **nie** Personen an; ohne Treffer: „kein Zugang“.
- Es werden keine Microsoft-Tokens gespeichert; Scopes nur `openid profile email`, kein Profilbild.

**Folgen:**
- Neue Env `DATA_ENCRYPTION_KEY` (32 Byte, base64) – Teil des Backups, Verlust heißt Secrets neu eintragen.
- Redirect-URI in Entra: `<APP_URL>/api/auth/entra/callback`. Büro-Link: `<APP_URL>/anmelden?betrieb=<kürzel>`.
- Weitere Microsoft-Daten (Kalender, Kontakte) bräuchten eine neue Entscheidung.
