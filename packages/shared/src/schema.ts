import {
  type AnyPgColumn,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export type WeightUnit = 'kg' | 'lb';
export type ThemePreference = 'dark' | 'light' | 'system';
export type HabitType = 'binary' | 'numeric';
export type HabitAutoSource = 'manual' | 'workout' | 'reading' | 'focus_mins';
export type ProjectStatus = 'active' | 'waiting' | 'done';
export type TaskStatus = 'todo' | 'done' | 'dropped';
export type TargetPeriodType = 'weekly' | 'monthly';
export type FocusMode = 'stopwatch' | 'pomodoro';
export type ExerciseType = 'weighted' | 'weighted_bw' | 'bodyweight' | 'timed';
export type WorkoutStatus = 'in_progress' | 'completed';
export type WorkoutSetTag = 'warmup' | 'working' | 'failure';
export type LibraryItemType = 'book' | 'webnovel' | 'article' | 'media';
export type LibraryItemStatus = 'reading' | 'completed' | 'queued' | 'dropped';
export type ProgressUnit = 'pages' | 'chapters' | 'episodes' | 'mins' | 'percent';

export interface WorkoutTemplateExercise {
  exercise_id: string;
  default_sets: number;
  default_rest_sec?: number;
  superset_group?: string | null;
}

export interface MorningBriefSuggestion {
  title: string;
  taskId?: string | null;
}

export interface MorningBriefPayload {
  date: string;
  headline: string;
  advice: string;
  suggestedTop3: MorningBriefSuggestion[];
  source: 'ai' | 'heuristic';
  generatedAt: string;
}

// 1. User Settings
export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id').primaryKey(),
  dayResetHour: integer('day_reset_hour').notNull().default(4),
  weightUnit: text('weight_unit').$type<WeightUnit>().notNull().default('kg'),
  defaultRestSec: integer('default_rest_sec').notNull().default(90),
  pomodoroMins: integer('pomodoro_mins').notNull().default(25),
  waterTargetMl: integer('water_target_ml').notNull().default(2500),
  theme: text('theme').$type<ThemePreference>().notNull().default('dark'),
  preferTelemetryOverManual: boolean('prefer_telemetry_over_manual').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 2. Daily Logs
export const dailyLogs = pgTable(
  'daily_logs',
  {
    userId: uuid('user_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    sleepStart: timestamp('sleep_start', { withTimezone: true }),
    sleepEnd: timestamp('sleep_end', { withTimezone: true }),
    sleepQuality: integer('sleep_quality'),
    phoneMinsManual: integer('phone_mins_manual'),
    energyScore: integer('energy_score'),
    waterMl: integer('water_ml'),
    bodyweightKg: numeric('bodyweight_kg', { precision: 5, scale: 2 }),
    scratchpadMd: text('scratchpad_md').notNull().default(''),
    reflectionWin: text('reflection_win').notNull().default(''),
    reflectionBlocker: text('reflection_blocker').notNull().default(''),
    reflectionNext: text('reflection_next').notNull().default(''),
    shutdownDone: boolean('shutdown_done').notNull().default(false),
    morningBriefJson: jsonb('morning_brief_json').$type<MorningBriefPayload | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.date] }),
    index('idx_daily_logs_user_date').on(table.userId, table.date),
  ],
);

// 3. Habits
export const habits = pgTable(
  'habits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    name: text('name').notNull(),
    groupName: text('group_name').notNull().default('Daily'),
    type: text('type').$type<HabitType>().notNull().default('binary'),
    targetValue: numeric('target_value', { precision: 8, scale: 2 }).default('1'),
    unit: text('unit').default(''),
    scheduleDays: integer('schedule_days')
      .array()
      .notNull()
      .default(sql`ARRAY[1,2,3,4,5,6,7]::integer[]`),
    targetPerWeek: integer('target_per_week'),
    autoSource: text('auto_source').$type<HabitAutoSource>().notNull().default('manual'),
    active: boolean('active').notNull().default(true),
    position: doublePrecision('position').notNull().default(1000),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_habits_user_active_pos').on(table.userId, table.active, table.position)],
);

// 4. Habit Logs
export const habitLogs = pgTable(
  'habit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    habitId: uuid('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    value: numeric('value', { precision: 8, scale: 2 }).notNull().default('0'),
    targetSnapshot: numeric('target_snapshot', { precision: 8, scale: 2 }),
    completed: boolean('completed').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_habit_logs_habit_date').on(table.habitId, table.date),
    index('idx_habit_logs_user_date').on(table.userId, table.date),
  ],
);

// 5. Projects
export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull().default('Personal'),
    status: text('status').$type<ProjectStatus>().notNull().default('active'),
    deadline: date('deadline', { mode: 'string' }),
    notesMd: text('notes_md').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_projects_user_status_deadline').on(table.userId, table.status, table.deadline)],
);

// 6. Tasks
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull(),
    listName: text('list_name').notNull().default('Inbox'),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => tasks.id, { onDelete: 'cascade' }),
    scheduledDate: date('scheduled_date', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    isTop3: boolean('is_top_3').notNull().default(false),
    rolloverCount: integer('rollover_count').notNull().default(0),
    recurrenceRule: text('recurrence_rule'),
    status: text('status').$type<TaskStatus>().notNull().default('todo'),
    notesMd: text('notes_md').notNull().default(''),
    position: doublePrecision('position').notNull().default(1000),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_tasks_user_status_sched').on(table.userId, table.status, table.scheduledDate),
    index('idx_tasks_user_due').on(table.userId, table.dueDate),
    index('idx_tasks_project').on(table.projectId),
    index('idx_tasks_parent').on(table.parentId),
  ],
);

// 7. Weekly / Monthly Targets
export const targets = pgTable(
  'targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull(),
    periodType: text('period_type').$type<TargetPeriodType>().notNull(),
    periodKey: text('period_key').notNull(),
    completed: boolean('completed').notNull().default(false),
    position: doublePrecision('position').notNull().default(1000),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_targets_user_period').on(table.userId, table.periodType, table.periodKey)],
);

// 8. Focus Sessions
export const focusSessions = pgTable(
  'focus_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    durationMins: integer('duration_mins').notNull(),
    mode: text('mode').$type<FocusMode>().notNull().default('pomodoro'),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_focus_user_started').on(table.userId, table.startedAt)],
);

// 9. Exercises
export const exercises = pgTable(
  'exercises',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    name: text('name').notNull(),
    muscleGroup: text('muscle_group').notNull(),
    type: text('type').$type<ExerciseType>().notNull().default('weighted'),
    defaultRestSec: integer('default_rest_sec').notNull().default(90),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_exercises_user_muscle').on(table.userId, table.muscleGroup)],
);

// 10. Workout Templates
export const workoutTemplates = pgTable(
  'workout_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    name: text('name').notNull(),
    exercisesJson: jsonb('exercises_json').$type<WorkoutTemplateExercise[]>().notNull().default([]),
    position: doublePrecision('position').notNull().default(1000),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_workout_templates_user_pos').on(table.userId, table.position)],
);

// 11. Workouts
export const workouts = pgTable(
  'workouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    templateId: uuid('template_id').references(() => workoutTemplates.id, { onDelete: 'set null' }),
    status: text('status').$type<WorkoutStatus>().notNull().default('in_progress'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    bodyweightKg: numeric('bodyweight_kg', { precision: 5, scale: 2 }),
    durationMins: integer('duration_mins'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_workouts_user_date').on(table.userId, table.date),
    index('idx_workouts_in_progress')
      .on(table.userId)
      .where(sql`${table.status} = 'in_progress'`),
  ],
);

// 12. Workout Sets
export const workoutSets = pgTable(
  'workout_sets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    workoutId: uuid('workout_id')
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'restrict' }),
    exerciseOrder: integer('exercise_order').notNull().default(0),
    setNo: integer('set_no').notNull(),
    supersetGroup: text('superset_group'),
    weightKg: numeric('weight_kg', { precision: 6, scale: 2 }),
    reps: integer('reps'),
    durationSec: integer('duration_sec'),
    tag: text('tag').$type<WorkoutSetTag>().notNull().default('working'),
    completed: boolean('completed').notNull().default(true),
    isPr: boolean('is_pr').notNull().default(false),
    prTypes: text('pr_types').array(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_workout_sets_workout_order').on(table.workoutId, table.exerciseOrder, table.setNo),
    index('idx_workout_sets_user_exercise').on(table.userId, table.exerciseId),
  ],
);

// 13. Library Items
export const libraryItems = pgTable(
  'library_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull(),
    author: text('author').notNull().default(''),
    type: text('type').$type<LibraryItemType>().notNull().default('book'),
    status: text('status').$type<LibraryItemStatus>().notNull().default('queued'),
    progressCurrent: integer('progress_current').notNull().default(0),
    progressTotal: integer('progress_total'),
    progressUnit: text('progress_unit').$type<ProgressUnit>().notNull().default('pages'),
    url: text('url'),
    rating: integer('rating'),
    notesMd: text('notes_md').notNull().default(''),
    startedAt: date('started_at', { mode: 'string' }),
    finishedAt: date('finished_at', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_library_user_status_updated').on(table.userId, table.status, table.updatedAt)],
);

// 14. Vault Notes
export const vaultNotes = pgTable(
  'vault_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull(),
    contentMd: text('content_md').notNull().default(''),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    url: text('url'),
    pinned: boolean('pinned').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_vault_user_pinned_updated').on(table.userId, table.pinned, table.updatedAt),
    index('idx_vault_tags_gin').using('gin', table.tags),
  ],
);

// 15. Weekly Resets (Proactive Sunday/Monday Seal-the-Week)
export const weeklyResets = pgTable(
  'weekly_resets',
  {
    userId: uuid('user_id').notNull(),
    weekKey: text('week_key').notNull(),
    aiSummary: text('ai_summary').notNull().default(''),
    topWin: text('top_win').notNull().default(''),
    topBlocker: text('top_blocker').notNull().default(''),
    sealedAt: timestamp('sealed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.weekKey] }),
    index('idx_weekly_resets_user_sealed').on(table.userId, table.sealedAt),
  ],
);

// 16. Daily Gemini AI Usage Tracking
export const aiUsageDaily = pgTable(
  'ai_usage_daily',
  {
    userId: uuid('user_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    requestsUsed: integer('requests_used').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    totalTokens: integer('total_tokens').notNull().default(0),
    lastRateLimitedAt: timestamp('last_rate_limited_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.date] }),
    index('idx_ai_usage_daily_user_date').on(table.userId, table.date),
  ],
);

export const schema = {
  userSettings,
  dailyLogs,
  habits,
  habitLogs,
  projects,
  tasks,
  targets,
  focusSessions,
  exercises,
  workoutTemplates,
  workouts,
  workoutSets,
  libraryItems,
  vaultNotes,
  weeklyResets,
  aiUsageDaily,
};
