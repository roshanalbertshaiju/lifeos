ALTER TABLE "daily_logs" ADD COLUMN IF NOT EXISTS "morning_brief_json" jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "weekly_resets" (
  "user_id" uuid NOT NULL,
  "week_key" text NOT NULL,
  "ai_summary" text DEFAULT '' NOT NULL,
  "top_win" text DEFAULT '' NOT NULL,
  "top_blocker" text DEFAULT '' NOT NULL,
  "sealed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "weekly_resets_user_id_week_key_pk" PRIMARY KEY("user_id","week_key")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_weekly_resets_user_sealed" ON "weekly_resets" USING btree ("user_id","sealed_at");
