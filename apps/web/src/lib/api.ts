import type {
  CreateFocusSessionInput,
  CreateHabitInput,
  CreateTaskInput,
  CreateVaultNoteInput,
  HabitAutoSource,
  HabitType,
  ShutdownCommitInput,
  TaskStatus,
  ThemePreference,
  UpdateSettingsInput,
  UpdateTaskInput,
  UpsertDailyLogInput,
  UpsertHabitLogInput,
  WeightUnit,
} from '@daily-os/shared';
import { getAccessToken } from './supabase';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api';

export interface UserSettingsDto {
  userId: string;
  dayResetHour: number;
  weightUnit: WeightUnit;
  defaultRestSec: number;
  pomodoroMins: number;
  theme: ThemePreference;
  preferTelemetryOverManual: boolean;
}

export interface DailyLogDto {
  date: string;
  sleepStart: string | null;
  sleepEnd: string | null;
  sleepQuality: number | null;
  phoneMinsManual: number | null;
  energyScore: number | null;
  bodyweightKg: number | null;
  scratchpadMd: string;
  reflectionWin: string;
  reflectionBlocker: string;
  reflectionNext: string;
  shutdownDone: boolean;
}

export interface HabitWithLogDto {
  id: string;
  name: string;
  groupName: string;
  type: HabitType;
  targetValue: number;
  unit: string;
  scheduleDays: number[];
  targetPerWeek: number | null;
  autoSource: HabitAutoSource;
  active: boolean;
  position: number;
  isScheduledToday: boolean;
  log: {
    id: string;
    value: number;
    completed: boolean;
    targetSnapshot: number | null;
  } | null;
}

export interface TaskDto {
  id: string;
  title: string;
  listName: string;
  projectId: string | null;
  projectTitle?: string | null;
  parentId: string | null;
  scheduledDate: string | null;
  dueDate: string | null;
  isTop3: boolean;
  rolloverCount: number;
  recurrenceRule: string | null;
  status: TaskStatus;
  notesMd: string;
  position: number;
  completedAt: string | null;
}

export interface DeadlinePillDto {
  id: string;
  kind: 'project' | 'task';
  title: string;
  dueDate: string;
  daysLeft: number;
}

export interface TodayPayloadDto {
  date: string;
  tomorrowDate: string;
  settings: UserSettingsDto;
  dailyLog: DailyLogDto;
  screenTime: { date: string; totalMins: number | null; source: 'manual' | 'telemetry' };
  latestBodyweightKg: number | null;
  habits: HabitWithLogDto[];
  top3: TaskDto[];
  todayTasks: TaskDto[];
  tomorrowTop3: TaskDto[];
  backlogCandidates: TaskDto[];
  deadlines: DeadlinePillDto[];
  todayFocusMins: number;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) message = errBody.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () =>
    apiFetch<{ ok: boolean; driver: 'pglite' | 'postgres'; authMode: string }>('/health'),

  getSettings: () =>
    apiFetch<{ settings: UserSettingsDto; authMode: string; userEmail: string | null }>('/settings'),

  updateSettings: (payload: UpdateSettingsInput) =>
    apiFetch<{ settings: UserSettingsDto }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getToday: (date?: string) =>
    apiFetch<TodayPayloadDto>(date ? `/today?date=${encodeURIComponent(date)}` : '/today'),

  upsertDailyLog: (date: string, payload: UpsertDailyLogInput) =>
    apiFetch<{ dailyLog: DailyLogDto }>(`/daily-logs/${date}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createHabit: (payload: CreateHabitInput) =>
    apiFetch<{ habit: HabitWithLogDto }>('/habits', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logHabit: (habitId: string, payload: UpsertHabitLogInput) =>
    apiFetch<{ log: { id: string; value: number; completed: boolean } }>(`/habits/${habitId}/log`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createTask: (payload: CreateTaskInput) =>
    apiFetch<{ task: TaskDto }>('/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTask: (taskId: string, payload: UpdateTaskInput) =>
    apiFetch<{ task: TaskDto }>(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTask: (taskId: string) =>
    apiFetch<{ ok: boolean }>(`/tasks/${taskId}`, {
      method: 'DELETE',
    }),

  commitShutdown: (payload: ShutdownCommitInput) =>
    apiFetch<{ ok: boolean; shutdownDone: boolean }>('/shutdown', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createVaultNote: (payload: CreateVaultNoteInput) =>
    apiFetch<{ note: { id: string; title: string } }>('/vault', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createFocusSession: (payload: CreateFocusSessionInput) =>
    apiFetch<{ session: { id: string; durationMins: number } }>('/focus-sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
