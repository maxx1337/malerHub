# 0031 Konfigurierbare Rechte: freischalten pro Rolle und Person

**Status:** angenommen (2026-12-20). Ergänzt [0011](0011-rollen.md) und [0005](0005-rls-zusaetzlich.md). Konzept und Entscheidungen: Issue #74.

**Kontext:** Rechte waren fest im Code (`packages/auth/src/permissions.ts`) und in den Policies (`roleIn(...)`). Betriebe wollen einzelnen Rollen oder Personen mehr erlauben, z. B. ein Vorarbeiter prüft Führerscheine oder die Geschäftsführung erledigt Meldungen. ADR 0011 sieht dafür Konfiguration bzw. Zuständigkeiten vor, keine neuen Rollen.

**Entscheidung:**
- **Nur freischalten, nie entziehen.** Die feste Matrix in `permissions.ts` ist das Minimum. Ein Betrieb kann zusätzlich ein Recht für eine ganze Rolle (`role_permissions`) oder für eine Person (`user_permissions`) freischalten. Keine Befristung.
- **Obergrenze im Code:** Freischaltbar sind nur die Rechte in `GRANTABLE_PERMISSIONS` (`packages/db/src/schema/permissions.ts`): `reports.view`, `reports.manage`, `announcements.manage`, `license.view`, `license.manage`, `license.review`, seit [0035](0035-sicherheitsunterweisung.md) auch `training.view`, `training.manage`, `training.instruct`, und nur für die Rollen `management` und `worker` (Admin und Büro haben sie ohnehin). Nie freischaltbar: Protokoll (`audit.view`, keine Verhaltenskontrolle), Personen verwalten und löschen, Importe. Ein CHECK auf beiden Tabellen hält das auch gegen direkte Schreibzugriffe fest.
- **Abhängigkeiten:** `reports.manage` schließt `reports.view` ein, `license.manage` und `license.review` schließen `license.view` ein, `training.manage` und `training.instruct` schließen `training.view` ein.
- **RLS rechnet selbst:** Neue Funktion `app_has_grant(text)` (`STABLE`, `SECURITY INVOKER`, liest die beiden Tabellen unter deren RLS für `app.tenant_id`/`app.user_id`/`app.role`). Policies prüfen `roleIn(<Standard>) or app_has_grant('<recht>')`. Die App gibt keine Rechteliste an die DB weiter. Damit bleibt RLS eine unabhängige zweite Schicht.
- **App:** `tenantContextFromSession` lädt die freigeschalteten Rechte einmal pro Anfrage (`ctx.grants`, über `app_permission_grants()`). `can(actor, p)` = Standard der Rolle oder `p` in `grants` (Obergrenze erneut geprüft).
- **Pflege nur durch Admins** (neues Recht `permissions.manage`, nicht freischaltbar), Seite „Verwaltung › Rechte“. Jede Änderung ins Audit-Log (`entityType: "permission"`, nur IDs). Die Betreiber-Oberfläche hat keinen Zugriff.

**Alternativen:**
- *Rechteliste aus der App per `set_config('app.permissions', …)`:* einfacher, aber die DB würde der App vertrauen. Verworfen.
- *Matrix komplett konfigurierbar (auch entziehen):* von der Person abgelehnt; Admin- und Büro-Rechte bleiben verlässlich.
- *`SECURITY DEFINER`-Funktion:* nicht nötig, weil `app_user` die eigenen Zeilen lesen darf.
- *Rechte je Baustelle:* später, eigenes Konzept.

**Folgen:**
- Pushes an „das Büro“ (neue Meldungen, Eskalationen) gehen weiter nur an Admin und Büro. Freigeschaltete Personen sehen die Daten in der App, bekommen aber keine Push-Hinweise dafür.
- Neue freischaltbare Rechte: in `GRANTABLE_PERMISSIONS`, CHECK (Migration) und den Policies ergänzen. Der Strukturtest `packages/auth/test/grants.test.ts` hält Liste, Bezeichnungen und Standard-Matrix zusammen.
- Person wechselt die Rolle: Freischaltungen bleiben gespeichert, wirken aber nur für `management` und `worker`.
