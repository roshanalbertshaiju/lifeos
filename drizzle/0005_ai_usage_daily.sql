CREATE TABLE IF NOT EXISTS "ai_usage_daily" (
  "user_id" uuid NOT NULL,
  "date" date NOT NULL,
  "requests_used" integer DEFAULT 0 NOT NULL,
  "input_tokens" integer DEFAULT 0 NOT NULL,
  "output_tokens" integer DEFAULT 0 NOT NULL,
  "total_tokens" integer DEFAULT 0 NOT NULL,
  "last_rate_limited_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_usage_daily_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_usage_daily_user_date" ON "ai_usage_daily" USING btree ("user_id","date");
