CREATE TABLE "daily_logs" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"sleep_start" timestamp with time zone,
	"sleep_end" timestamp with time zone,
	"sleep_quality" integer,
	"phone_mins_manual" integer,
	"energy_score" integer,
	"bodyweight_kg" numeric(5, 2),
	"scratchpad_md" text DEFAULT '' NOT NULL,
	"reflection_win" text DEFAULT '' NOT NULL,
	"reflection_blocker" text DEFAULT '' NOT NULL,
	"reflection_next" text DEFAULT '' NOT NULL,
	"shutdown_done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_logs_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"muscle_group" text NOT NULL,
	"type" text DEFAULT 'weighted' NOT NULL,
	"default_rest_sec" integer DEFAULT 90 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "focus_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"task_id" uuid,
	"project_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"duration_mins" integer NOT NULL,
	"mode" text DEFAULT 'pomodoro' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "habit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"habit_id" uuid NOT NULL,
	"date" date NOT NULL,
	"value" numeric(8, 2) DEFAULT '0' NOT NULL,
	"target_snapshot" numeric(8, 2),
	"completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "habits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"group_name" text DEFAULT 'Daily' NOT NULL,
	"type" text DEFAULT 'binary' NOT NULL,
	"target_value" numeric(8, 2) DEFAULT '1',
	"unit" text DEFAULT '',
	"schedule_days" integer[] DEFAULT ARRAY[1,2,3,4,5,6,7]::integer[] NOT NULL,
	"target_per_week" integer,
	"auto_source" text DEFAULT 'manual' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"position" double precision DEFAULT 1000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "library_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"author" text DEFAULT '' NOT NULL,
	"type" text DEFAULT 'book' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"progress_current" integer DEFAULT 0 NOT NULL,
	"progress_total" integer,
	"progress_unit" text DEFAULT 'pages' NOT NULL,
	"url" text,
	"rating" integer,
	"notes_md" text DEFAULT '' NOT NULL,
	"started_at" date,
	"finished_at" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"category" text DEFAULT 'Personal' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"deadline" date,
	"notes_md" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"period_type" text NOT NULL,
	"period_key" text NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"position" double precision DEFAULT 1000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"list_name" text DEFAULT 'Inbox' NOT NULL,
	"project_id" uuid,
	"parent_id" uuid,
	"scheduled_date" date,
	"due_date" date,
	"is_top_3" boolean DEFAULT false NOT NULL,
	"rollover_count" integer DEFAULT 0 NOT NULL,
	"recurrence_rule" text,
	"status" text DEFAULT 'todo' NOT NULL,
	"notes_md" text DEFAULT '' NOT NULL,
	"position" double precision DEFAULT 1000 NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"day_reset_hour" integer DEFAULT 4 NOT NULL,
	"weight_unit" text DEFAULT 'kg' NOT NULL,
	"default_rest_sec" integer DEFAULT 90 NOT NULL,
	"pomodoro_mins" integer DEFAULT 25 NOT NULL,
	"theme" text DEFAULT 'dark' NOT NULL,
	"prefer_telemetry_over_manual" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vault_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"content_md" text DEFAULT '' NOT NULL,
	"tags" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"url" text,
	"pinned" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workout_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workout_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"exercise_order" integer DEFAULT 0 NOT NULL,
	"set_no" integer NOT NULL,
	"superset_group" text,
	"weight_kg" numeric(6, 2),
	"reps" integer,
	"duration_sec" integer,
	"tag" text DEFAULT 'working' NOT NULL,
	"completed" boolean DEFAULT true NOT NULL,
	"is_pr" boolean DEFAULT false NOT NULL,
	"pr_types" text[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workout_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"exercises_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" double precision DEFAULT 1000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"template_id" uuid,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"bodyweight_kg" numeric(5, 2),
	"duration_mins" integer,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habit_logs" ADD CONSTRAINT "habit_logs_habit_id_habits_id_fk" FOREIGN KEY ("habit_id") REFERENCES "public"."habits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_id_tasks_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_template_id_workout_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."workout_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_daily_logs_user_date" ON "daily_logs" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_exercises_user_muscle" ON "exercises" USING btree ("user_id","muscle_group");--> statement-breakpoint
CREATE INDEX "idx_focus_user_started" ON "focus_sessions" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_habit_logs_habit_date" ON "habit_logs" USING btree ("habit_id","date");--> statement-breakpoint
CREATE INDEX "idx_habit_logs_user_date" ON "habit_logs" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_habits_user_active_pos" ON "habits" USING btree ("user_id","active","position");--> statement-breakpoint
CREATE INDEX "idx_library_user_status_updated" ON "library_items" USING btree ("user_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "idx_projects_user_status_deadline" ON "projects" USING btree ("user_id","status","deadline");--> statement-breakpoint
CREATE INDEX "idx_targets_user_period" ON "targets" USING btree ("user_id","period_type","period_key");--> statement-breakpoint
CREATE INDEX "idx_tasks_user_status_sched" ON "tasks" USING btree ("user_id","status","scheduled_date");--> statement-breakpoint
CREATE INDEX "idx_tasks_user_due" ON "tasks" USING btree ("user_id","due_date");--> statement-breakpoint
CREATE INDEX "idx_tasks_project" ON "tasks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_tasks_parent" ON "tasks" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "idx_vault_user_pinned_updated" ON "vault_notes" USING btree ("user_id","pinned","updated_at");--> statement-breakpoint
CREATE INDEX "idx_vault_tags_gin" ON "vault_notes" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "idx_workout_sets_workout_order" ON "workout_sets" USING btree ("workout_id","exercise_order","set_no");--> statement-breakpoint
CREATE INDEX "idx_workout_sets_user_exercise" ON "workout_sets" USING btree ("user_id","exercise_id");--> statement-breakpoint
CREATE INDEX "idx_workout_templates_user_pos" ON "workout_templates" USING btree ("user_id","position");--> statement-breakpoint
CREATE INDEX "idx_workouts_user_date" ON "workouts" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_workouts_in_progress" ON "workouts" USING btree ("user_id") WHERE "workouts"."status" = 'in_progress';