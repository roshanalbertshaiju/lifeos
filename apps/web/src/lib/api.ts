import type {
  CreateFocusSessionInput,
  CreateHabitInput,
  CreateLibraryItemInput,
  CreateProjectInput,
  CreateTargetInput,
  CreateTaskInput,
  CreateVaultNoteInput,
  HabitAutoSource,
  HabitType,
  LibraryItemStatus,
  LibraryItemType,
  ProgressUnit,
  ProjectStatus,
  ReorderTasksInput,
  ShutdownCommitInput,
  TargetPeriodType,
  TaskStatus,
  ThemePreference,
  UpdateLibraryItemInput,
  UpdateLibraryProgressInput,
  UpdateProjectInput,
  UpdateSettingsInput,
  UpdateTargetInput,
  UpdateTaskInput,
  UpdateVaultNoteInput,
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

export interface ProjectDto {
  id: string;
  title: string;
  category: string;
  status: ProjectStatus;
  deadline: string | null;
  notesMd: string;
  createdAt: string;
  totalTasks: number;
  doneTasks: number;
  tasks: TaskDto[];
}

export interface TargetDto {
  id: string;
  title: string;
  periodType: TargetPeriodType;
  periodKey: string;
  completed: boolean;
  position: number;
}

export interface LibraryItemDto {
  id: string;
  title: string;
  author: string;
  type: LibraryItemType;
  status: LibraryItemStatus;
  progressCurrent: number;
  progressTotal: number | null;
  progressUnit: ProgressUnit;
  url: string | null;
  rating: number | null;
  notesMd: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface VaultNoteDto {
  id: string;
  title: string;
  contentMd: string;
  tags: string[];
  url: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScratchpadMatchDto {
  date: string;
  scratchpadMd: string;
  reflectionWin: string;
  updatedAt: string;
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

  getTasks: () => apiFetch<{ tasks: TaskDto[]; lists: string[] }>('/tasks'),

  createTask: (payload: CreateTaskInput) =>
    apiFetch<{ task: TaskDto }>('/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTask: (taskId: string, payload: UpdateTaskInput) =>
    apiFetch<{ task: TaskDto; spawnedTask?: TaskDto | null }>(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  reorderTasks: (payload: ReorderTasksInput) =>
    apiFetch<{ ok: boolean }>('/tasks/reorder', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteTask: (taskId: string) =>
    apiFetch<{ ok: boolean }>(`/tasks/${taskId}`, {
      method: 'DELETE',
    }),

  getProjects: () => apiFetch<{ projects: ProjectDto[] }>('/projects'),

  createProject: (payload: CreateProjectInput) =>
    apiFetch<{ project: ProjectDto }>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProject: (projectId: string, payload: UpdateProjectInput) =>
    apiFetch<{ project: ProjectDto }>(`/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteProject: (projectId: string) =>
    apiFetch<{ ok: boolean }>(`/projects/${projectId}`, {
      method: 'DELETE',
    }),

  getTargets: (weekKey?: string, monthKey?: string) => {
    const params = new URLSearchParams();
    if (weekKey) params.set('weekKey', weekKey);
    if (monthKey) params.set('monthKey', monthKey);
    const qs = params.toString();
    return apiFetch<{
      weekKey: string;
      monthKey: string;
      weekly: TargetDto[];
      monthly: TargetDto[];
    }>(`/targets${qs ? `?${qs}` : ''}`);
  },

  createTarget: (payload: CreateTargetInput) =>
    apiFetch<{ target: TargetDto }>('/targets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTarget: (targetId: string, payload: UpdateTargetInput) =>
    apiFetch<{ target: TargetDto }>(`/targets/${targetId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTarget: (targetId: string) =>
    apiFetch<{ ok: boolean }>(`/targets/${targetId}`, {
      method: 'DELETE',
    }),

  commitShutdown: (payload: ShutdownCommitInput) =>
    apiFetch<{ ok: boolean; shutdownDone: boolean }>('/shutdown', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getLibrary: (filters?: { status?: string; type?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters?.type && filters.type !== 'all') params.set('type', filters.type);
    const qs = params.toString();
    return apiFetch<{ items: LibraryItemDto[] }>(`/library${qs ? `?${qs}` : ''}`);
  },

  createLibraryItem: (payload: CreateLibraryItemInput) =>
    apiFetch<{ item: LibraryItemDto }>('/library', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateLibraryItem: (id: string, payload: UpdateLibraryItemInput) =>
    apiFetch<{ item: LibraryItemDto }>(`/library/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateLibraryProgress: (id: string, payload: UpdateLibraryProgressInput) =>
    apiFetch<{ item: LibraryItemDto }>(`/library/${id}/progress`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteLibraryItem: (id: string) =>
    apiFetch<{ ok: boolean }>(`/library/${id}`, {
      method: 'DELETE',
    }),

  getVault: (filters?: { q?: string; tag?: string }) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.tag) params.set('tag', filters.tag);
    const qs = params.toString();
    return apiFetch<{
      notes: VaultNoteDto[];
      scratchpads: ScratchpadMatchDto[];
      allTags: string[];
    }>(`/vault${qs ? `?${qs}` : ''}`);
  },

  createVaultNote: (payload: CreateVaultNoteInput) =>
    apiFetch<{ note: VaultNoteDto }>('/vault', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVaultNote: (id: string, payload: UpdateVaultNoteInput) =>
    apiFetch<{ note: VaultNoteDto }>(`/vault/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteVaultNote: (id: string) =>
    apiFetch<{ ok: boolean }>(`/vault/${id}`, {
      method: 'DELETE',
    }),

  createFocusSession: (payload: CreateFocusSessionInput) =>
    apiFetch<{ session: { id: string; durationMins: number } }>('/focus-sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
