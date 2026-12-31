-- Weitere Push-Anlässe (ADR 0043): Der Job vermerkt, worüber er schon informiert hat, und liest dafür nur die
-- nötigen Spalten (keine Inhalte, keine Unterschriften).
GRANT UPDATE ("submission_notified_at") ON "license_checks" TO job_service;
--> statement-breakpoint
GRANT SELECT ("created_at", "office_notified_at"), UPDATE ("office_notified_at") ON "training_questions" TO job_service;
--> statement-breakpoint
GRANT SELECT ("talk_required", "talk_notified_at"), UPDATE ("talk_notified_at") ON "training_records" TO job_service;
--> statement-breakpoint
GRANT SELECT ("created_at", "notified_at"), UPDATE ("notified_at") ON "training_talks" TO job_service;
--> statement-breakpoint
GRANT SELECT ("held_notified_at"), UPDATE ("held_notified_at") ON "import_runs" TO job_service;
--> statement-breakpoint
GRANT UPDATE ("progress_notified_at", "stale_notified_at") ON "reports" TO job_service;
--> statement-breakpoint
-- Hinweis „Einsatzplan geändert“: Konto zum WinWorker-Mitarbeiter finden.
GRANT SELECT ("tenant_id", "user_id", "employee_external_id") ON "employee_links" TO job_service;
--> statement-breakpoint
-- „Erneut benachrichtigen“ beim Ändern eines Aushangs (Policy: nur mit announcements.manage).
GRANT UPDATE ("reannounced_at") ON "announcements" TO app_user;
