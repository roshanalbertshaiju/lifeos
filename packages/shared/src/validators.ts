import { z } from 'zod';

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const updateSettingsSchema = z.object({
  dayResetHour: z.number().int().min(0).max(12).optional(),
  weightUnit: z.enum(['kg', 'lb']).optional(),
  defaultRestSec: z.number().int().min(15).max(600).optional(),
  pomodoroMins: z.number().int().min(5).max(120).optional(),
  theme: z.enum(['dark', 'light', 'system']).optional(),
  preferTelemetryOverManual: z.boolean().optional(),
});

export const upsertDailyLogSchema = z.object({
  sleepStart: z.string().datetime({ offset: true }).nullable().optional(),
  sleepEnd: z.string().datetime({ offset: true }).nullable().optional(),
  sleepQuality: z.number().int().min(1).max(5).nullable().optional(),
  phoneMinsManual: z.number().int().min(0).max(1440).nullable().optional(),
  energyScore: z.number().int().min(1).max(5).nullable().optional(),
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
  targetValue: z.number().positive().default(1),
  unit: z.string().max(24).default(''),
  scheduleDays: z.array(z.number().int().min(1).max(7)).min(1).default([1, 2, 3, 4, 5, 6, 7]),
  targetPerWeek: z.number().int().min(1).max(7).nullable().optional(),
  autoSource: z.enum(['manual', 'workout', 'reading', 'focus_mins']).default('manual'),
  position: z.number().optional(),
});

export const updateHabitSchema = createHabitSchema.partial().extend({
  active: z.boolean().optional(),
});

export const upsertHabitLogSchema = z.object({
  date: isoDateSchema,
  value: z.number().min(0).optional(),
  completed: z.boolean().optional(),
});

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
      reflectionWin: z.string().optional(),
      reflectionBlocker: z.string().optional(),
      reflectionNext: z.string().optional(),
    })
    .optional(),
  tomorrowTop3Ids: z.array(z.string().uuid()).max(3).default([]),
  tomorrowNewTop3Titles: z.array(z.string().trim().min(1).max(240)).max(3).default([]),
});

export const createVaultNoteSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200),
  contentMd: z.string().default(''),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  url: z.string().url().nullable().optional(),
  pinned: z.boolean().optional().default(false),
});

export const createFocusSessionSchema = z.object({
  id: z.string().uuid().optional(),
  taskId: z.string().uuid().nullable().optional(),
  projectId: z.string().uuid().nullable().optional(),
  startedAt: z.string().datetime({ offset: true }).optional(),
  durationMins: z.number().int().min(1).max(600),
  mode: z.enum(['stopwatch', 'pomodoro']).default('pomodoro'),
  note: z.string().max(500).optional().default(''),
});

export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
export type UpsertDailyLogInput = z.input<typeof upsertDailyLogSchema>;
export type CreateHabitInput = z.input<typeof createHabitSchema>;
export type UpdateHabitInput = z.input<typeof updateHabitSchema>;
export type UpsertHabitLogInput = z.input<typeof upsertHabitLogSchema>;
export type CreateTaskInput = z.input<typeof createTaskSchema>;
export type UpdateTaskInput = z.input<typeof updateTaskSchema>;
export type ShutdownCommitInput = z.input<typeof shutdownCommitSchema>;
export type CreateVaultNoteInput = z.input<typeof createVaultNoteSchema>;
export type CreateFocusSessionInput = z.input<typeof createFocusSessionSchema>;
