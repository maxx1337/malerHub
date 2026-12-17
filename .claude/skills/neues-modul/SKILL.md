---
name: neues-modul
description: Neues Fachmodul in MalerHub anlegen (z. B. Führerscheinkontrolle, Meldungen) – Feature-Ordner, Drizzle-Schema mit tenant_id, RLS-Policies, API, UI, Tests und Eintrag in die Modul-Registry. Nutzen, wenn ein neues Modul oder Feature-Bereich entsteht.
---

# Neues Modul

Module sind getrennte Feature-Ordner und pro Mandant aktivierbar. Keine betriebsspezifische Logik im Code – Betriebsspezifisches gehört in `tenants.settings` bzw. Moduleinstellungen (Daten).

## Vorher klären

- Zweck, Rollen (wer sieht/ändert was), personenbezogene Daten + Löschfristen (docs/privacy.md).
- Keine Leistungs-/Verhaltenskontrolle, keine Standortprofile. Bei Personen-/Standortdaten **den Menschen fragen**.

## Struktur (Konvention)

```
packages/db/src/schema/<modul>/*.ts        # Tabellen mit tenant_id + pgPolicy
packages/db/test/<modul>*.rls.test.ts      # RLS-Tests
apps/web/src/modules/<modul>/
  module.ts        # Registry-Eintrag: id, Name, Rollen, Navigation
  server/          # Use-Cases: Autorisierung (Tenant/Rolle/Besitz) + db().withTenant(...)
  components/      # UI (shadcn/ui, mobile first, große Touch-Ziele, einfache Sprache)
  *.test.ts        # Unit-Tests der Use-Cases/Policies
apps/web/src/app/(app)/<modul>/            # Routen
apps/web/e2e/<modul>.spec.ts               # E2E auf Android-Viewport
```

## Schritte

1. Schema + Migration + RLS-Tests: Skill `db-migration` befolgen.
2. Use-Cases in `server/`: zuerst `requirePermission("<modul>.<aktion>")` (neues Recht in `packages/auth/src/permissions.ts` ergänzen) bzw. Besitz prüfen, dann `db().withTenant(ctx, fn)`. Sensible Zugriffe mit `writeAudit(...)` protokollieren (nur IDs).
3. Eingaben mit Zod validieren (`packages/shared`).
4. UI: Deutsch, einfache Sprache, große Touch-Ziele, Barrierefreiheit (Skill `frontend-design` für Gestaltung).
5. Registry-Eintrag (`module.ts`) und Aktivierung pro Mandant über `tenants.settings.modules`. Eintrag in `apps/web/src/modules/registry.ts` (`MODULES`), Seiten mit `requireModule(ctx, id)`; Seed aktiviert das Modul für die Test-Betriebe; Betreiber: `pnpm db:module`. Vorbild: `modules/license-check`.
5a. Fotos/Uploads: `CameraCapture` (nur Kamera) → `enqueueUpload(...)` (Outbox, funktioniert ohne Netz; ohne `file` für Einträge mit optionalem Foto, Server dann `readPhotoUpload(…, { optional: true })`, Vorbild `modules/reports`). Endpunkt: Route Handler mit `requireUser()` + `readPhotoUpload(request, ctx.userId)` (`src/server/uploads.ts`), Datei über `fileStorage()`, Anzeige nur per signierter URL; `idempotencyKey` als eindeutige Spalte speichern, Wiederholung mit 2xx beantworten (docs/architecture.md → PWA). Benachrichtigungen ohne Personendaten im Text.
5b. Startseite „Heute“: Aufgaben des Moduls in `modules/<modul>/today.ts` (nur Anzahlen oder eigene Aufgaben, keine Namen), in `server/today.ts` eintragen, Test in `server/today.test.ts`.
6. Jobs (Erinnerungen): pg-boss-Handler als reine, idempotente Funktionen; in Vitest direkt aufrufen.
7. Tests: Unit (Use-Cases), RLS, E2E (Pixel-7-Viewport).
8. Doku: `docs/architecture.md` (Module), ggf. ADR, AGENTS.md falls Konventionen neu.

## Definition of Done

Siehe AGENTS.md. Zusätzlich: Worker sieht nur eigene Daten (App-Test **und** RLS-Test).
