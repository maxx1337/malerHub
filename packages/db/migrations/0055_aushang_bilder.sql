CREATE TABLE "announcement_file_deletions" (
	"storage_key" text PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcement_file_deletions_key_ck" CHECK (starts_with("announcement_file_deletions"."storage_key", 'announcements/' || "announcement_file_deletions"."tenant_id"::text || '/'))
);
--> statement-breakpoint
ALTER TABLE "announcement_file_deletions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "announcement_requests" (
	"tenant_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcement_requests_tenant_id_idempotency_key_pk" PRIMARY KEY("tenant_id","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "announcement_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "photo_id" uuid;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "photo_key" text;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "photo_byte_size" integer;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "photo_alt" text;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "thumb_key" text;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "announcement_file_deletions" ADD CONSTRAINT "announcement_file_deletions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_requests" ADD CONSTRAINT "announcement_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcement_file_deletions_tenant_idx" ON "announcement_file_deletions" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_photo_id_unique" UNIQUE("photo_id");--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_photo_key_unique" UNIQUE("photo_key");--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_thumb_key_unique" UNIQUE("thumb_key");--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_photo_ck" CHECK (num_nonnulls("announcements"."photo_id", "announcements"."photo_key", "announcements"."photo_byte_size", "announcements"."photo_alt", "announcements"."thumb_key") in (0, 5));--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_photo_size_ck" CHECK ("announcements"."photo_byte_size" between 1 and 10485760);--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_photo_alt_ck" CHECK (char_length("announcements"."photo_alt") <= 300 and char_length(btrim("announcements"."photo_alt")) >= 1);--> statement-breakpoint
CREATE POLICY "announcement_file_deletions_insert" ON "announcement_file_deletions" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("announcement_file_deletions"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('announcements.manage')));--> statement-breakpoint
CREATE POLICY "announcement_file_deletions_select_job" ON "announcement_file_deletions" AS PERMISSIVE FOR SELECT TO "job_service" USING ("announcement_file_deletions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcement_file_deletions_insert_job" ON "announcement_file_deletions" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("announcement_file_deletions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcement_file_deletions_delete_job" ON "announcement_file_deletions" AS PERMISSIVE FOR DELETE TO "job_service" USING ("announcement_file_deletions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcement_requests_select" ON "announcement_requests" AS PERMISSIVE FOR SELECT TO "app_user" USING ("announcement_requests"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('announcements.manage')));--> statement-breakpoint
CREATE POLICY "announcement_requests_insert" ON "announcement_requests" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("announcement_requests"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('announcements.manage')));