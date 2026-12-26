import type {
  CoachChatRequestInput,
  CoachLiveRitualMode,
  CoachLiveTokenRequestInput,
  CoachLiveVoice,
  CoachTaskToolName,
  CoachToolExecuteRequestInput,
  DailySignal,
  MorningBriefPayload,
  RecentSleepStats,
  WeeklyResetCommitInput,
  CreateExerciseInput,
  CreateFocusSessionInput,
  CreateHabitInput,
  CreateLibraryItemInput,
  CreateProjectInput,
  CreateTargetInput,
  CreateTaskInput,
  CreateVaultNoteInput,
  CreateWorkoutTemplateInput,
  DayTier,
  ExerciseType,
  FinishWorkoutInput,
  HabitAutoSource,
  HabitType,
  LibraryItemStatus,
  LibraryItemType,
  ProgressUnit,
  ProjectStatus,
  ReorderTasksInput,
  ShutdownCommitInput,
  StartWorkoutInput,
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
  UpdateWorkoutInput,
  UpsertDailyLogInput,
  UpsertHabitLogInput,
  UpsertWorkoutSetInput,
  WeightUnit,
  WorkoutSetTag,
  WorkoutStatus,
  WorkoutTemplateExercise,
} from '@daily-os/shared';
import { getAccessToken, refreshAccessToken } from './supabase';
import { enqueueOfflineMutation } from './offlineQueue';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api';
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

export interface UserSettingsDto {
  userId: string;
  dayResetHour: number;
  weightUnit: WeightUnit;
  defaultRestSec: number;
  pomodoroMins: number;
  waterTargetMl: number;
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
  waterMl: number | null;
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
  streak?: number;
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

export interface ActiveSleepDto {
  date: string;
  sleepStart: string;
}

export interface TodayPayloadDto {
  date: string;
  tomorrowDate: string;
  yesterdayDate?: string;
  settings: UserSettingsDto;
  dailyLog: DailyLogDto;
  activeSleep: ActiveSleepDto | null;
  screenTime: { date: string; totalMins: number | null; source: 'manual' | 'telemetry' };
  latestBodyweightKg: number | null;
  bodyweight7dAvg?: number | null;
  habits: HabitWithLogDto[];
  top3: TaskDto[];
  todayTasks: TaskDto[];
  tomorrowTop3: TaskDto[];
  backlogCandidates: TaskDto[];
  deadlines: DeadlinePillDto[];
  todayFocusMins: number;
  dailyScore?: {
    score: number;
    tier: DayTier;
  };
  momentum?: {
    activeStreak: number;
    momentum14dPct: number;
    missedYesterday: boolean;
    yesterdayShutdownDone: boolean;
  };
  yesterdayNext?: string;
  sleepTrend?: RecentSleepStats;
  morningBrief?: MorningBriefPayload | null;
  weeklyReset?: {
    active: boolean;
    sealed: boolean;
    reviewWeekKey: string;
    nextWeekKey: string;
  };
  signals?: DailySignal[];
}

export interface WeeklyResetPayloadDto {
  weekKey: string;
  nextWeekKey: string;
  fromDate: string;
  toDate: string;
  windowActive: boolean;
  sealed: boolean;
  sealedAt: string | null;
  aiSummary: string;
  topWin: string;
  topBlocker: string;
  stats: {
    habitCompletionPct: number;
    deepWorkHours: number;
    tasksCompleted: number;
    stuckCount: number;
    workoutsCompleted: number;
    prsHit: number;
  };
  habitDropoffs: Array<{ id: string; name: string; pct: number; done: number; total: number }>;
  stuckTasks: Array<{
    id: string;
    title: string;
    listName: string;
    rolloverCount: number;
    scheduledDate: string | null;
  }>;
  reflections: Array<{ date: string; win: string; blocker: string; next: string }>;
  nextWeekTargets: TargetDto[];
}

export interface CalendarDayCellDto {
  date: string;
  score: number;
  tier: DayTier;
  top3Done: number;
  top3Total: number;
  habitsDone: number;
  habitsTotal: number;
  waterMl: number | null;
  waterTargetMl: number;
  waterHit: boolean;
  sleepMins: number | null;
  sleepQuality: number | null;
  focusMins: number;
  phoneMins: number | null;
  workoutCount: number;
  prCount: number;
  shutdownDone: boolean;
  isFuture: boolean;
  isToday: boolean;
  isGraceEditable: boolean;
}

export interface CalendarPayloadDto {
  month: string;
  today: string;
  yesterday: string;
  days: CalendarDayCellDto[];
  summary: {
    activeStreak: number;
    momentum14dPct: number;
    missedYesterday: boolean;
    fullSweepCount: number;
    showedUpCount: number;
    monthAvgScore: number;
    totalFocusMins: number;
    totalWorkouts: number;
    totalPrs: number;
  };
}

export interface DayDossierWorkoutDto {
  id: string;
  templateName: string;
  durationMins: number | null;
  totalSets: number;
  totalVolumeKg: number;
  prCount: number;
  prs: Array<{
    setId: string;
    exerciseName: string;
    weightKg: number | null;
    reps: number | null;
    durationSec: number | null;
    prTypes: string[];
  }>;
  notes: string;
}

export interface DayDossierPayloadDto {
  date: string;
  logicalToday: string;
  isToday: boolean;
  canGraceEdit: boolean;
  score: number;
  tier: DayTier;
  settings: {
    weightUnit: WeightUnit;
    waterTargetMl: number;
    dayResetHour: number;
  };
  dailyLog: DailyLogDto;
  latestBodyweightKg: number | null;
  sleepMins: number | null;
  focusMins: number;
  focusSessions: Array<{
    id: string;
    durationMins: number;
    mode: string;
    note: string;
    startedAt: string;
  }>;
  habits: HabitWithLogDto[];
  top3: TaskDto[];
  tasks: TaskDto[];
  workouts: DayDossierWorkoutDto[];
}

export interface ExerciseDto {
  id: string;
  name: string;
  muscleGroup: string;
  type: ExerciseType;
  defaultRestSec: number;
  archived: boolean;
}

export interface WorkoutTemplateDto {
  id: string;
  name: string;
  exercisesJson: WorkoutTemplateExercise[];
  position: number;
  lastPerformed: string | null;
}

export interface WorkoutSetDto {
  id: string;
  workoutId: string;
  exerciseId: string;
  exerciseOrder: number;
  setNo: number;
  supersetGroup: string | null;
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  tag: WorkoutSetTag;
  completed: boolean;
  isPr: boolean;
  prTypes: string[] | null;
}

export interface ActiveWorkoutDto {
  id: string;
  date: string;
  templateId: string | null;
  status: WorkoutStatus;
  startedAt: string;
  endedAt: string | null;
  bodyweightKg: number | null;
  durationMins: number | null;
  notes: string;
  sets: WorkoutSetDto[];
}

export interface GhostSetDto {
  setNo: number;
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  tag: WorkoutSetTag;
}

export interface RecentWorkoutDto {
  id: string;
  date: string;
  templateName: string;
  durationMins: number | null;
  bodyweightKg: number | null;
  setCount: number;
  totalVolumeKg: number;
  prCount: number;
  notes: string;
}

export interface WorkoutsOverviewDto {
  activeWorkout: ActiveWorkoutDto | null;
  ghosts: Record<string, GhostSetDto[]>;
  exercises: ExerciseDto[];
  templates: WorkoutTemplateDto[];
  recentSessions: RecentWorkoutDto[];
  latestBodyweightKg: number | null;
}

export interface WorkoutFinishSummaryDto {
  workoutId: string;
  date: string;
  durationMins: number;
  totalSets: number;
  totalVolumeKg: number;
  prsHit: Array<{
    setId: string;
    exerciseName: string;
    weightKg: number | null;
    reps: number | null;
    durationSec: number | null;
    prTypes: string[];
  }>;
}

export interface InsightsPayloadDto {
  range: '7d' | '30d' | '90d';
  fromDate: string;
  toDate: string;
  sleep: {
    avgHours: number | null;
    bedtimeDriftMins: number | null;
    series: Array<{
      date: string;
      hours: number | null;
      quality: number | null;
      bedtimeHour: number | null;
      wakeHour: number | null;
    }>;
  };
  phoneVsFocus: {
    source: 'manual' | 'telemetry';
    series: Array<{
      date: string;
      phoneHours: number | null;
      deepWorkHours: number;
      source: 'manual' | 'telemetry';
    }>;
  };
  habits: {
    heatmap: Array<{
      date: string;
      completed: number;
      total: number;
      pct: number;
      level: number;
    }>;
    breakdown: Array<{
      id: string;
      name: string;
      groupName: string;
      pct7d: number;
      pct30d: number;
    }>;
  };
  strength: {
    selectedExerciseId: string | null;
    selectedExerciseName: string | null;
    exercises: Array<{ id: string; name: string; muscleGroup: string; hasData: boolean }>;
    series: Array<{
      date: string;
      est1RmKg: number;
      topWeightKg: number;
      topReps: number;
      isPr: boolean;
    }>;
  };
  bodyweight: {
    series: Array<{ date: string; value: number | null; rollingAvg: number | null }>;
  };
  hydration?: {
    targetMl: number;
    avgMl: number | null;
    goalHitDays: number;
    series: Array<{ date: string; waterMl: number | null }>;
  };
  weeklyReview: {
    weekKey: string;
    fromDate: string;
    toDate: string;
    habitCompletionPct: number;
    tasksCompleted: number;
    tasksRolledOver: number;
    deepWorkHours: number;
    workoutsCompleted: number;
    prsHit: number;
    reflections: Array<{ date: string; win: string; blocker: string; next: string }>;
    pinnedNotes: Array<{ id: string; title: string; tags: string[] }>;
  };
}

export interface CoachUsageDto {
  date: string;
  requestsUsed: number;
  requestLimit: number;
  totalTokens: number;
  tokenLimit: number;
  usedPercent: number;
  remainingPercent: number;
  status: 'ok' | 'warning' | 'critical' | 'exhausted';
  rateLimited: boolean;
}

export interface CoachStatusDto {
  configured: boolean;
  model: string;
  liveModel: string;
  liveVoices: CoachLiveVoice[];
  mode: 'interactions' | 'unconfigured';
  suggestedPrompts: string[];
  usage?: CoachUsageDto;
}

export interface CoachContextSummaryDto {
  top3Total: number;
  top3Done: number;
  habitsScheduled: number;
  habitsDone: number;
  todayFocusMins: number;
  sleepHours: number | null;
  recentWorkouts: number;
  pinnedNotes: number;
}

export interface CoachActionDto {
  tool: CoachTaskToolName;
  ok: boolean;
  summary: string;
}

export interface CoachChatResponseDto {
  reply: string;
  model: string;
  mode: 'interactions';
  interactionId: string | null;
  contextDate: string;
  contextSummary: CoachContextSummaryDto;
  suggestedFollowUps: string[];
  actions?: CoachActionDto[];
  mutatedTasks?: boolean;
  usage?: CoachUsageDto;
}

export interface CoachToolExecuteResponseDto {
  ok: boolean;
  mutatedTasks: boolean;
  summary: string;
  result: Record<string, unknown>;
}

export interface CoachLiveTokenResponseDto {
  token: string;
  model: string;
  voice: CoachLiveVoice;
  apiVersion: 'v1beta';
  expiresAt: string;
  contextDate: string;
  contextSummary: CoachContextSummaryDto;
  usage?: CoachUsageDto;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = globalThis.setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    timeoutMs,
  );
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { offlineFallback?: () => T; timeoutMs?: number },
): Promise<T> {
  const method = (init?.method || 'GET').toUpperCase();
  const canQueueOffline =
    Boolean(init?.offlineFallback) &&
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE');

  // Short-circuit offline BEFORE calling getAccessToken() so expired JWTs don't stall offline queueing
  if (canQueueOffline && typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineMutation({
      method: method as 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      path,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return init!.offlineFallback!();
  }

  const token = await getAccessToken();
  const buildHeaders = (bearer: string | null) => {
    const h = new Headers(init?.headers);
    if (init?.body && !h.has('Content-Type')) {
      h.set('Content-Type', 'application/json');
    }
    if (bearer) {
      h.set('Authorization', `Bearer ${bearer}`);
    }
    return h;
  };

  const timeoutMs = init?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  try {
    let res = await fetchWithTimeout(`${API_BASE}${path}`, { ...init, headers: buildHeaders(token) }, timeoutMs);
    // Single silent JWT refresh + retry if token expired while tab slept
    if (res.status === 401 && path !== '/health') {
      const refreshed = await refreshAccessToken();
      if (refreshed && refreshed !== token) {
        res = await fetchWithTimeout(
          `${API_BASE}${path}`,
          { ...init, headers: buildHeaders(refreshed) },
          timeoutMs,
        );
      }
    }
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
    if (res.status === 204) {
      return {} as T;
    }
    const text = await res.text();
    if (!text.trim()) {
      return {} as T;
    }
    return JSON.parse(text) as T;
  } catch (err) {
    // Queue on genuine network failure or timeout when offlineFallback is supplied
    const isNetworkErr =
      err instanceof TypeError ||
      (err instanceof DOMException && err.name === 'TimeoutError');
    if (canQueueOffline && isNetworkErr) {
      await enqueueOfflineMutation({
        method: method as 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        path,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return init!.offlineFallback!();
    }
    throw err;
  }
}

export const api = {
  getHealth: () =>
    apiFetch<{
      ok: boolean;
      driver: 'pglite' | 'postgres';
      authMode: string;
      aiConfigured?: boolean;
      supabaseUrl?: string | null;
      supabasePublishableKey?: string | null;
    }>('/health'),

  getSettings: () =>
    apiFetch<{ settings: UserSettingsDto; authMode: string; userEmail: string | null }>('/settings'),

  updateSettings: (payload: UpdateSettingsInput) =>
    apiFetch<{ settings: UserSettingsDto }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getToday: (date?: string) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    params.set('hour', String(new Date().getHours()));
    return apiFetch<TodayPayloadDto>(`/today?${params.toString()}`);
  },

  upsertDailyLog: (date: string, payload: UpsertDailyLogInput) =>
    apiFetch<{ dailyLog: DailyLogDto; offlineQueued?: boolean }>(`/daily-logs/${date}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
      offlineFallback: () => ({
        offlineQueued: true,
        dailyLog: {
          date,
          sleepStart: payload.sleepStart ?? null,
          sleepEnd: payload.sleepEnd ?? null,
          sleepQuality: payload.sleepQuality ?? null,
          phoneMinsManual: payload.phoneMinsManual ?? null,
          energyScore: payload.energyScore ?? null,
          waterMl: payload.waterMl ?? null,
          bodyweightKg: payload.bodyweightKg ?? null,
          scratchpadMd: payload.scratchpadMd ?? '',
          reflectionWin: payload.reflectionWin ?? '',
          reflectionBlocker: payload.reflectionBlocker ?? '',
          reflectionNext: payload.reflectionNext ?? '',
          shutdownDone: payload.shutdownDone ?? false,
        },
      }),
    }),

  createHabit: (payload: CreateHabitInput) =>
    apiFetch<{ habit: HabitWithLogDto }>('/habits', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteHabit: (habitId: string) =>
    apiFetch<{ ok: boolean; id: string }>(`/habits/${habitId}`, {
      method: 'DELETE',
      offlineFallback: () => ({ ok: true, id: habitId }),
    }),

  logHabit: (habitId: string, payload: UpsertHabitLogInput) =>
    apiFetch<{ log: { id: string; value: number; completed: boolean } }>(`/habits/${habitId}/log`, {
      method: 'PUT',
      body: JSON.stringify(payload),
      offlineFallback: () => ({
        log: {
          id: crypto.randomUUID(),
          value: payload.value ?? (payload.completed ? 1 : 0),
          completed: Boolean(payload.completed),
        },
      }),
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
      offlineFallback: () => ({ ok: true }),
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
      offlineFallback: () => ({ ok: true, shutdownDone: true }),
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
      offlineFallback: () => ({
        session: { id: crypto.randomUUID(), durationMins: payload.durationMins },
      }),
    }),

  // Workouts (offline-safe set logging!)
  getWorkoutsOverview: () => apiFetch<WorkoutsOverviewDto>('/workouts/overview'),

  createExercise: (payload: CreateExerciseInput) =>
    apiFetch<{ exercise: ExerciseDto }>('/exercises', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createWorkoutTemplate: (payload: CreateWorkoutTemplateInput) =>
    apiFetch<{ template: WorkoutTemplateDto }>('/workout-templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteWorkoutTemplate: (id: string) =>
    apiFetch<{ ok: boolean }>(`/workout-templates/${id}`, { method: 'DELETE' }),

  startWorkout: (payload: StartWorkoutInput) =>
    apiFetch<{ workout: ActiveWorkoutDto; ghosts: Record<string, GhostSetDto[]> }>('/workouts/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWorkout: (id: string, payload: UpdateWorkoutInput) =>
    apiFetch<{ workout: ActiveWorkoutDto }>(`/workouts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      offlineFallback: () => ({
        workout: {
          id,
          date: '',
          templateId: null,
          status: 'in_progress',
          startedAt: new Date().toISOString(),
          endedAt: null,
          bodyweightKg: payload.bodyweightKg ?? null,
          durationMins: null,
          notes: payload.notes ?? '',
          sets: [],
        },
      }),
    }),

  upsertWorkoutSet: (workoutId: string, payload: UpsertWorkoutSetInput) => {
    const setId = payload.id || crypto.randomUUID();
    const withId = { ...payload, id: setId };
    return apiFetch<{ set: WorkoutSetDto }>(`/workouts/${workoutId}/sets`, {
      method: 'PUT',
      body: JSON.stringify(withId),
      offlineFallback: () => ({
        set: {
          id: setId,
          workoutId,
          exerciseId: payload.exerciseId,
          exerciseOrder: payload.exerciseOrder ?? 0,
          setNo: payload.setNo,
          supersetGroup: payload.supersetGroup ?? null,
          weightKg: payload.weightKg ?? null,
          reps: payload.reps ?? null,
          durationSec: payload.durationSec ?? null,
          tag: payload.tag ?? 'working',
          completed: payload.completed ?? true,
          isPr: false,
          prTypes: null,
        },
      }),
    });
  },

  deleteWorkoutSet: (workoutId: string, setId: string) =>
    apiFetch<{ ok: boolean }>(`/workouts/${workoutId}/sets/${setId}`, {
      method: 'DELETE',
      offlineFallback: () => ({ ok: true }),
    }),

  finishWorkout: (id: string, payload?: FinishWorkoutInput) =>
    apiFetch<{ summary: WorkoutFinishSummaryDto }>(`/workouts/${id}/finish`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  deleteWorkout: (id: string) =>
    apiFetch<{ ok: boolean }>(`/workouts/${id}`, { method: 'DELETE' }),

  // Insights & Interactive Calendar / Day Dossier
  getInsights: (range: '7d' | '30d' | '90d', exerciseId?: string) => {
    const params = new URLSearchParams({ range });
    if (exerciseId) params.set('exerciseId', exerciseId);
    return apiFetch<InsightsPayloadDto>(`/insights?${params.toString()}`);
  },

  getCalendar: (month?: string) =>
    apiFetch<CalendarPayloadDto>(
      month ? `/calendar?month=${encodeURIComponent(month)}` : '/calendar',
    ),

  getDayDossier: (date: string) =>
    apiFetch<DayDossierPayloadDto>(`/day/${encodeURIComponent(date)}`),

  // Gemini Daily OS Coach
  getCoachStatus: (date?: string, warm = false) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (warm) params.set('warm', '1');
    const qs = params.toString();
    return apiFetch<CoachStatusDto>(`/coach/status${qs ? `?${qs}` : ''}`);
  },

  sendCoachMessage: (payload: CoachChatRequestInput, signal?: AbortSignal) =>
    apiFetch<CoachChatResponseDto>('/coach/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
      timeoutMs: 90_000,
    }),

  createCoachLiveToken: (payload?: CoachLiveTokenRequestInput, signal?: AbortSignal) =>
    apiFetch<CoachLiveTokenResponseDto & { ritualMode?: CoachLiveRitualMode }>('/coach/live/token', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
      signal,
      timeoutMs: 20_000,
    }),

  getMorningBrief: (date?: string, refresh = false) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (refresh) params.set('refresh', '1');
    const qs = params.toString();
    return apiFetch<{ brief: MorningBriefPayload }>(`/coach/brief${qs ? `?${qs}` : ''}`, {
      timeoutMs: 35_000,
    });
  },

  refreshMorningBrief: (date?: string) =>
    apiFetch<{ brief: MorningBriefPayload }>('/coach/brief/refresh', {
      method: 'POST',
      body: JSON.stringify(date ? { date } : {}),
      timeoutMs: 35_000,
    }),

  getWeeklyReset: (date?: string) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    params.set('hour', String(new Date().getHours()));
    return apiFetch<WeeklyResetPayloadDto>(`/weekly-reset?${params.toString()}`, {
      timeoutMs: 35_000,
    });
  },

  commitWeeklyReset: (payload: WeeklyResetCommitInput) =>
    apiFetch<{ ok: boolean; weekKey: string; nextWeekKey: string; sealedAt: string; createdTargets: TargetDto[] }>(
      '/weekly-reset/commit',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  executeCoachTool: (payload: CoachToolExecuteRequestInput) =>
    apiFetch<CoachToolExecuteResponseDto>('/coach/tools/execute', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 15_000,
    }),

  // Export All Data (.zip containing data.json + Markdown folders)
  downloadExportArchive: async () => {
    let token = await getAccessToken();
    const doFetch = (bearer: string | null) => {
      const headers = new Headers();
      if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
      return fetchWithTimeout(`${API_BASE}/export`, { headers }, 30_000);
    };
    let res = await doFetch(token);
    if (res.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed && refreshed !== token) {
        token = refreshed;
        res = await doFetch(token);
      }
    }
    if (!res.ok) {
      let message = `Export failed (${res.status})`;
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) message = err.error;
      } catch {
        // ignore parse failure
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const disp = res.headers.get('Content-Disposition') || '';
    const match = /filename="([^"]+)"/.exec(disp);
    a.href = url;
    a.download = match?.[1] || 'daily-os-export.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
