-- Antwort beim Erledigen: Admin/Büro setzen `reply` (Policy reports_update), der Job vermerkt den Push.
GRANT UPDATE ("reply") ON "reports" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("done_notified_at") ON "reports" TO job_service;
