-- Bild am Aushang: RLS auch für den Tabelleneigentümer, minimale Rechte je Rolle.
ALTER TABLE "announcement_requests" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "announcement_file_deletions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- notified_at bleibt dem Job vorbehalten.
GRANT UPDATE ("photo_id", "photo_key", "photo_byte_size", "photo_alt", "thumb_key", "revision") ON "announcements" TO app_user;
--> statement-breakpoint
-- Verarbeitete Uploads: nur lesen und eintragen, nie ändern oder löschen.
GRANT SELECT, INSERT ON "announcement_requests" TO app_user;
--> statement-breakpoint
-- Löschaufträge: die App trägt ein, der Job arbeitet ab.
GRANT INSERT ON "announcement_file_deletions" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "announcement_file_deletions" TO job_service;
