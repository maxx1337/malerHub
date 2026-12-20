---
name: neues-modul
description: Neues Fachmodul in MalerHub anlegen (z. B. Führerscheinkontrolle, Meldungen) – Feature-Ordner, Drizzle-Schema mit tenant_id, RLS-Policies, Service, UI, Tests und Eintrag in die Modul-Registry. Nutzen, wenn ein neues Modul oder Feature-Bereich entsteht.
---

# Neues Modul

Module sind getrennte Feature-Ordner und pro Mandant aktivierbar. Keine betriebsspezifische Logik im Code: Betriebsspezifisches gehört in `tenants.settings` bzw. Moduleinstellungen (Daten). Vorbilder: `modules/announcements` (klein), `modules/reports` (Fotos, offline), `modules/license-check` (Jobs, PDF).

## Vorher klären

- Zweck, Rollen (wer sieht/ändert was), personenbezogene Daten und Löschfristen (docs/privacy.md).
- Keine Leistungs-/Verhaltenskontrolle, keine Standortprofile. Bei Personen-/Standortdaten **den Menschen fragen**.
- Muster der Seiten bestimmen und vorhandene Bausteine wählen ([docs/qualitaet.md](../../../docs/qualitaet.md)).

## Struktur (wie im Repo)

```
packages/db/src/schema/<modul>.ts            # Tabellen mit tenant_id + pgPolicy
packages/db/test/<modul>.rls.test.ts         # RLS-Tests
apps/web/src/modules/<modul>/
  module.ts        # Registry-Eintrag (ModuleDefinition): id, name, href, permission, entryFor
  domain.ts        # Typen, Zod-Schemas, Texte; auch im Browser genutzt, daher nur zod/@malerhub/shared/Typen
  service.ts       # Use-Cases: authorize(ctx, "<modul>.<aktion>") + withModule(db, ctx, MODULE_ID, …) + writeAudit
  today.ts         # Aufgaben für die Startseite „Heute“ (nur Anzahlen oder eigene Aufgaben)
  search.ts        # Treffer für /suche (optional)
  jobs.ts          # pg-boss-Handler (optional)
  components/      # UI
  <modul>.test.ts  # Service-Tests mit createTestDatabase()
apps/web/src/app/<route>/page.tsx + loading.tsx
apps/web/e2e/<route>.spec.ts                 # E2E auf Android-Viewport
```

## Schritte

1. Schema, Migration, RLS-Tests: Skill `db-migration`.
2. Service: zuerst `authorize(ctx, "<modul>.<aktion>")` (neues Recht in `packages/auth/src/permissions.ts`) bzw. Besitz prüfen, dann `withModule(db, ctx, MODULE_ID, fn)` (`server/module-guard.ts`: prüft den Modulschalter in derselben Transaktion; neue Funktionen in `server/module-guard.test.ts` eintragen). Sensible Zugriffe mit `writeAudit(...)` (nur IDs); neuen `entityType` mit deutschem Namen in `AUDIT_ENTITIES` (`server/audit-view.ts`) eintragen.
3. Eingaben mit Zod in `domain.ts` validieren.
4. Seiten: `requireUser()` bzw. `requirePermission()`, `requireModule(ctx, id)`, `Page` mit `back`, `loading.tsx` mit `PageSkeleton`, Tabellen über `DataTable` mit sortierbaren Spalten, PDFs über `buildTableReport`. Neuer Bereich: Icon und Kurztext in `META` (`components/app-shell.tsx`).
5. Registry: `modules/registry.ts` (`MODULES`), Aktivierung pro Betrieb in `tenants.settings.modules`; Seed aktiviert das Modul für die Test-Betriebe; Betreiber: `pnpm db:module`.
6. Fotos/Uploads: `CameraCapture` (Live-Aufnahme; Pflicht nur, wo das Foto den aktuellen Zustand belegen muss, wie beim Führerschein, sonst ist auch Galerie erlaubt, immer ohne EXIF neu erzeugt) → `enqueueUpload(...)` (Outbox, geht ohne Netz; ohne `file` für Einträge mit optionalem Foto, Server dann `readPhotoUpload(…, { optional: true })`, Vorbild `modules/reports`). Endpunkt: Route Handler mit `requireUser()` + `readPhotoUpload(request, ctx.userId)` (`server/uploads.ts`), Datei über `fileStorage()`, Anzeige nur per signierter URL; `idempotencyKey` als eindeutige Spalte, Wiederholung mit 2xx beantworten (docs/architecture.md → PWA). Benachrichtigungen ohne Personendaten.
7. Startseite: `today.ts` in `server/today.ts` eintragen, Test in `server/today.test.ts`. Suche: `search.ts` in `server/search.ts` eintragen. Hilfe: Anleitung in `modules/help.ts`.
8. Jobs (Erinnerungen): reine, idempotente Funktionen; in Vitest direkt aufrufen.
9. Tests: Service (Rechte je Rolle), RLS, E2E (Pixel-7-Viewport). UI-Abnahme: Skill `ui-feinschliff`.
10. Doku: `docs/architecture.md` (Module), ggf. ADR, AGENTS.md falls Konventionen neu, CHANGELOG.

## Definition of Done

Siehe AGENTS.md. Zusätzlich: Worker sieht nur eigene Daten (Service-Test **und** RLS-Test).
