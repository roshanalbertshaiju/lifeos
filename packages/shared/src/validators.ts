import { z } from 'zod';

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    if (!y || !m || !d) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, 'Invalid calendar date');

export const isoMonthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM')
  .refine((val) => {
    const [y, m] = val.split('-').map(Number);
    return Boolean(y && m && m >= 1 && m <= 12);
  }, 'Invalid calendar month');

export const uuidSchema = z.string().uuid();

export const updateSettingsSchema = z.object({
  dayResetHour: z.number().int().min(0).max(12).optional(),
  weightUnit: z.enum(['kg', 'lb']).optional(),
  defaultRestSec: z.number().int().min(15).max(600).optional(),
  pomodoroMins: z.number().int().min(5).max(120).optional(),
  waterTargetMl: z.number().int().min(500).max(10000).optional(),
  theme: z.enum(['dark', 'light', 'system']).optional(),
  preferTelemetryOverManual: z.boolean().optional(),
});

export const upsertDailyLogSchema = z.object({
  sleepStart: z.string().datetime({ offset: true }).nullable().optional(),
  sleepEnd: z.string().datetime({ offset: true }).nullable().optional(),
  sleepQuality: z.number().int().min(1).max(5).nullable().optional(),
  phoneMinsManual: z.number().int().min(0).max(1440).nullable().optional(),
  energyScore: z.number().int().min(1).max(5).nullable().optional(),
  waterMl: z.number().int().min(0).max(20000).nullable().optional(),
  bodyweightKg: z.number().min(20).max(350).nullable().optional(),
  scratchpadMd: z.string().optional(),
  reflectionWin: z.string().optional(),
  reflectionBlocker: z.string().optional(),
  reflectionNext: z.string().optional(),
  shutdownDone: z.boolean().optional(),
});

export const createHabitSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  groupName: z.string().trim().min(1).max(60).default('Daily'),
  type: z.enum(['binary', 'numeric']).default('binary'),
  targetValue: z.number().positive().max(999999.99).default(1),
  unit: z.string().max(24).default(''),
  scheduleDays: z.array(z.number().int().min(1).max(7)).min(1).default([1, 2, 3, 4, 5, 6, 7]),
  targetPerWeek: z.number().int().min(1).max(7).nullable().optional(),
  autoSource: z.enum(['manual', 'workout', 'reading', 'focus_mins']).default('manual'),
  position: z.number().optional(),
});

export const updateHabitSchema = createHabitSchema.omit({ id: true }).partial().extend({
  active: z.boolean().optional(),
});

export const upsertHabitLogSchema = z.object({
  date: isoDateSchema,
  value: z.number().min(0).max(999999.99).optional(),
  completed: z.boolean().optional(),
});

export const createProjectSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(60).default('Personal'),
  status: z.enum(['active', 'waiting', 'done']).default('active'),
  deadline: isoDateSchema.nullable().optional(),
  notesMd: z.string().optional().default(''),
});

export const updateProjectSchema = createProjectSchema.omit({ id: true }).partial();

export const createTaskSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(240),
  listName: z.string().trim().min(1).max(60).default('Inbox'),
  projectId: z.string().uuid().nullable().optional(),
  parentId: z.string().uuid().nullable().optional(),
  scheduledDate: isoDateSchema.nullable().optional(),
  dueDate: isoDateSchema.nullable().optional(),
  isTop3: z.boolean().optional().default(false),
  recurrenceRule: z.string().max(120).nullable().optional(),
  notesMd: z.string().optional().default(''),
  position: z.number().optional(),
});

export const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  listName: z.string().trim().min(1).max(60).optional(),
  projectId: z.string().uuid().nullable().optional(),
  parentId: z.string().uuid().nullable().optional(),
  scheduledDate: isoDateSchema.nullable().optional(),
  dueDate: isoDateSchema.nullable().optional(),
  isTop3: z.boolean().optional(),
  rolloverCount: z.number().int().min(0).optional(),
  recurrenceRule: z.string().max(120).nullable().optional(),
  status: z.enum(['todo', 'done', 'dropped']).optional(),
  notesMd: z.string().optional(),
  position: z.number().optional(),
});

export const reorderTasksSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        position: z.number(),
      }),
    )
    .min(1),
});

export const createTargetSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200),
  periodType: z.enum(['weekly', 'monthly']),
  periodKey: z.string().trim().min(4).max(20),
  completed: z.boolean().optional().default(false),
  position: z.number().optional(),
});

export const updateTargetSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  completed: z.boolean().optional(),
  position: z.number().optional(),
});

export const shutdownCommitSchema = z.object({
  date: isoDateSchema,
  tomorrowDate: isoDateSchema,
  triage: z
    .array(
      z.object({
        taskId: z.string().uuid(),
        action: z.enum(['tomorrow', 'backlog', 'drop', 'keep']),
      }),
    )
    .default([]),
  dailyLogPatch: z
    .object({
      phoneMinsManual: z.number().int().min(0).max(1440).nullable().optional(),
      energyScore: z.number().int().min(1).max(5).nullable().optional(),
      waterMl: z.number().int().min(0).max(20000).nullable().optional(),
      reflectionWin: z.string().optional(),
      reflectionBlocker: z.string().optional(),
      reflectionNext: z.string().optional(),
    })
    .optional(),
  tomorrowTop3Ids: z.array(z.string().uuid()).max(3).default([]),
  tomorrowNewTop3Titles: z.array(z.string().trim().min(1).max(240)).max(3).default([]),
  sleepStart: z.string().datetime({ offset: true }).optional(),
  sleepTargetDate: isoDateSchema.optional(),
});

export const createLibraryItemSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(220),
  author: z.string().trim().max(160).optional().default(''),
  type: z.enum(['book', 'webnovel', 'article', 'media']).default('book'),
  status: z.enum(['reading', 'completed', 'queued', 'dropped']).default('queued'),
  progressCurrent: z.number().int().min(0).optional().default(0),
  progressTotal: z.number().int().positive().nullable().optional(),
  progressUnit: z.enum(['pages', 'chapters', 'episodes', 'mins', 'percent']).optional().default('pages'),
  url: z.string().trim().url().nullable().optional().or(z.literal('')),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  notesMd: z.string().optional().default(''),
  startedAt: isoDateSchema.nullable().optional(),
  finishedAt: isoDateSchema.nullable().optional(),
});

export const updateLibraryItemSchema = createLibraryItemSchema.omit({ id: true }).partial();

export const updateLibraryProgressSchema = z.object({
  delta: z.number().int().optional(),
  progressCurrent: z.number().int().min(0).optional(),
  date: isoDateSchema.optional(),
});

export const createVaultNoteSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200),
  contentMd: z.string().default(''),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  url: z.string().trim().url().nullable().optional().or(z.literal('')),
  pinned: z.boolean().optional().default(false),
});

export const updateVaultNoteSchema = createVaultNoteSchema.omit({ id: true }).partial();

export const createFocusSessionSchema = z.object({
  id: z.string().uuid().optional(),
  taskId: z.string().uuid().nullable().optional(),
  projectId: z.string().uuid().nullable().optional(),
  startedAt: z.string().datetime({ offset: true }).optional(),
  durationMins: z.number().int().min(1).max(600),
  mode: z.enum(['stopwatch', 'pomodoro']).default('pomodoro'),
  note: z.string().max(500).optional().default(''),
});

export const createExerciseSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  muscleGroup: z.string().trim().min(1).max(60),
  type: z.enum(['weighted', 'weighted_bw', 'bodyweight', 'timed']).default('weighted'),
  defaultRestSec: z.number().int().min(15).max(600).default(90),
});

export const workoutTemplateExerciseSchema = z.object({
  exercise_id: z.string().uuid(),
  default_sets: z.number().int().min(1).max(20).default(3),
  default_rest_sec: z.number().int().min(15).max(600).optional(),
  superset_group: z.string().max(8).nullable().optional(),
});

export const createWorkoutTemplateSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  exercisesJson: z.array(workoutTemplateExerciseSchema).default([]),
  position: z.number().optional(),
});

export const startWorkoutSchema = z.object({
  id: z.string().uuid().optional(),
  date: isoDateSchema.optional(),
  templateId: z.string().uuid().nullable().optional(),
  bodyweightKg: z.number().min(20).max(350).nullable().optional(),
  notes: z.string().max(1000).optional().default(''),
});

export const updateWorkoutSchema = z.object({
  bodyweightKg: z.number().min(20).max(350).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

export const upsertWorkoutSetSchema = z.object({
  id: z.string().uuid().optional(),
  exerciseId: z.string().uuid(),
  exerciseOrder: z.number().int().min(0).default(0),
  setNo: z.number().int().min(1).max(50),
  supersetGroup: z.string().max(8).nullable().optional(),
  weightKg: z.number().min(-200).max(600).nullable().optional(),
  reps: z.number().int().min(0).max(500).nullable().optional(),
  durationSec: z.number().int().min(0).max(7200).nullable().optional(),
  tag: z.enum(['warmup', 'working', 'failure']).default('working'),
  completed: z.boolean().default(true),
});

export const finishWorkoutSchema = z.object({
  durationMins: z.number().int().min(1).max(600).optional(),
  bodyweightKg: z.number().min(20).max(350).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

export const coachMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(12000),
});

export const coachChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  date: isoDateSchema.optional(),
  history: z.array(coachMessageSchema).max(20).optional().default([]),
  previousInteractionId: z.string().max(240).nullable().optional(),
});

export const COACH_LIVE_VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Zephyr'] as const;
export type CoachLiveVoice = (typeof COACH_LIVE_VOICES)[number];

export const COACH_LIVE_RITUAL_MODES = [
  'freeform',
  'morning_brief',
  'evening_shutdown',
  'weekly_reset',
] as const;
export type CoachLiveRitualMode = (typeof COACH_LIVE_RITUAL_MODES)[number];

export const coachLiveTokenRequestSchema = z.object({
  date: isoDateSchema.optional(),
  voice: z.enum(COACH_LIVE_VOICES).optional().default('Kore'),
  ritualMode: z.enum(COACH_LIVE_RITUAL_MODES).optional().default('freeform'),
  history: z.array(coachMessageSchema).max(12).optional().default([]),
});

export const COACH_TASK_TOOL_NAMES = [
  'list_tasks',
  'create_task',
  'update_task',
  'delete_task',
  'create_habit',
  'log_habit',
  'delete_habit',
  'create_target',
  'seal_day_shutdown',
  'get_daily_os_details',
] as const;
export type CoachTaskToolName = (typeof COACH_TASK_TOOL_NAMES)[number];

export const weeklyResetCommitSchema = z.object({
  weekKey: z.string().trim().min(6).max(20),
  nextWeekKey: z.string().trim().min(6).max(20),
  topWin: z.string().max(1000).optional().default(''),
  topBlocker: z.string().max(1000).optional().default(''),
  aiSummary: z.string().max(2000).optional(),
  pruneTasks: z
    .array(
      z.object({
        taskId: z.string().uuid(),
        action: z.enum(['keep', 'backlog', 'drop']),
      }),
    )
    .default([]),
  nextWeekTargets: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
});

export const coachToolExecuteRequestSchema = z.object({
  name: z.enum(COACH_TASK_TOOL_NAMES),
  args: z.record(z.unknown()).optional().default({}),
  date: isoDateSchema.optional(),
});

export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
export type UpsertDailyLogInput = z.input<typeof upsertDailyLogSchema>;
export type CreateHabitInput = z.input<typeof createHabitSchema>;
export type UpdateHabitInput = z.input<typeof updateHabitSchema>;
export type UpsertHabitLogInput = z.input<typeof upsertHabitLogSchema>;
export type CreateProjectInput = z.input<typeof createProjectSchema>;
export type UpdateProjectInput = z.input<typeof updateProjectSchema>;
export type CreateTaskInput = z.input<typeof createTaskSchema>;
export type UpdateTaskInput = z.input<typeof updateTaskSchema>;
export type ReorderTasksInput = z.input<typeof reorderTasksSchema>;
export type CreateTargetInput = z.input<typeof createTargetSchema>;
export type UpdateTargetInput = z.input<typeof updateTargetSchema>;
export type ShutdownCommitInput = z.input<typeof shutdownCommitSchema>;
export type CreateLibraryItemInput = z.input<typeof createLibraryItemSchema>;
export type UpdateLibraryItemInput = z.input<typeof updateLibraryItemSchema>;
export type UpdateLibraryProgressInput = z.input<typeof updateLibraryProgressSchema>;
export type CreateVaultNoteInput = z.input<typeof createVaultNoteSchema>;
export type UpdateVaultNoteInput = z.input<typeof updateVaultNoteSchema>;
export type CreateFocusSessionInput = z.input<typeof createFocusSessionSchema>;
export type CreateExerciseInput = z.input<typeof createExerciseSchema>;
export type CreateWorkoutTemplateInput = z.input<typeof createWorkoutTemplateSchema>;
export type StartWorkoutInput = z.input<typeof startWorkoutSchema>;
export type UpdateWorkoutInput = z.input<typeof updateWorkoutSchema>;
export type UpsertWorkoutSetInput = z.input<typeof upsertWorkoutSetSchema>;
export type FinishWorkoutInput = z.input<typeof finishWorkoutSchema>;
export type CoachMessageInput = z.input<typeof coachMessageSchema>;
export type CoachChatRequestInput = z.input<typeof coachChatRequestSchema>;
export type CoachLiveTokenRequestInput = z.input<typeof coachLiveTokenRequestSchema>;
export type CoachToolExecuteRequestInput = z.input<typeof coachToolExecuteRequestSchema>;
export type WeeklyResetCommitInput = z.input<typeof weeklyResetCommitSchema>;
