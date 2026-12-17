ALTER TABLE "reports" ADD COLUMN "thumb_key" text;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_thumb_key_unique" UNIQUE("thumb_key");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_thumb_ck" CHECK ("reports"."thumb_key" is null or "reports"."photo_key" is not null);