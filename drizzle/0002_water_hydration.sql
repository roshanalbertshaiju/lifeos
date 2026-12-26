ALTER TABLE "daily_logs" ADD COLUMN IF NOT EXISTS "water_ml" integer;
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "water_target_ml" integer DEFAULT 2500 NOT NULL;
