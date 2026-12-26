import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Flame, Moon, Sun } from 'lucide-react';
import {
  addDays,
  calculateSleepMinutes,
  computeDailyScore,
  computeDayTier,
  getDayPeriod,
  getRemainingDayMinutes,
  parseWallClockUtcToLocal,
  shouldPromptMorningCheckin,
} from '@daily-os/shared/domain';
import { api, type TodayPayloadDto } from '@/lib/api';
import { useTheme } from '@/app/ThemeProvider';
import { useFocusTimerActions } from '@/app/FocusTimerProvider';
import { VitalsStrip } from './VitalsStrip';
import { ExecutionBento } from './ExecutionBento';
import { HabitStacks } from './HabitStacks';
import { ScratchpadRail } from './ScratchpadRail';
import { GoingToSleepModal, WakeCheckinModal } from './SleepSessionModals';
import { MorningBriefBanner } from './MorningBriefBanner';

interface TodayViewProps {
  date: string;
  onOpenShutdown: () => void;
  onReviewYesterday: (yesterdayDate: string) => void;
  onOpenCoachPrompt?: (prompt: string) => void;
  onStartVoiceRitual?: (mode: 'morning_brief' | 'evening_shutdown' | 'weekly_reset') => void;
  onOpenWeeklyReset?: () => void;
}

function formatReadableDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function TodayView({
  date,
  onOpenShutdown,
  onReviewYesterday,
  onOpenCoachPrompt,
  onStartVoiceRitual,
  onOpenWeeklyReset,
}: TodayViewProps) {
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const { startFocus } = useFocusTimerActions();
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [editingSleepStart, setEditingSleepStart] = useState(false);
  const [wakeModalOpen, setWakeModalOpen] = useState(false);
  const [dismissedWakeKey, setDismissedWakeKey] = useState<string | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = ['today', date] as const;

  const todayQuery = useQuery({
    queryKey: todayKey,
    queryFn: () => api.getToday(date),
    placeholderData: keepPreviousData,
  });

  // Lazily fetch (and cache on server) the daily Morning Brief if Today doesn't have one cached yet
  const briefQuery = useQuery({
    queryKey: ['morning-brief', date],
    queryFn: () => api.getMorningBrief(date),
    enabled: Boolean(todayQuery.data && !todayQuery.data.morningBrief),
    staleTime: 60 * 60_000,
    retry: false,
  });

  const refreshBriefMutation = useMutation({
    mutationFn: () => api.refreshMorningBrief(date),
    onSuccess: (res) => {
      queryClient.setQueryData(['morning-brief', date], res);
      queryClient.setQueryData<TodayPayloadDto>(todayKey, (cur) =>
        cur ? { ...cur, morningBrief: res.brief } : cur,
      );
      void queryClient.invalidateQueries({ queryKey: todayKey });
    },
  });

  const invalidateToday = () => {
    void queryClient.invalidateQueries({ queryKey: todayKey });
    void queryClient.invalidateQueries({ queryKey: ['calendar'] });
  };

  const dailyLogMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.upsertDailyLog(date, patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: todayKey });
      const prev = queryClient.getQueryData<TodayPayloadDto>(todayKey);
      if (prev) {
        const nextDailyLog = { ...prev.dailyLog, ...patch };
        queryClient.setQueryData<TodayPayloadDto>(todayKey, {
          ...prev,
          dailyLog: nextDailyLog,
          screenTime:
            'phoneMinsManual' in patch
              ? { ...prev.screenTime, totalMins: (patch.phoneMinsManual as number | null) ?? null }
              : prev.screenTime,
          latestBodyweightKg:
            typeof patch.bodyweightKg === 'number' ? patch.bodyweightKg : prev.latestBodyweightKg,
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(todayKey, ctx.prev);
    },
    onSuccess: (res) => {
      // Preserve existing cached fields when offline-queued fallback returns partial defaults
      if (!res.offlineQueued) {
        queryClient.setQueryData<TodayPayloadDto>(todayKey, (cur) =>
          cur
            ? {
                ...cur,
                dailyLog: res.dailyLog,
                screenTime:
                  cur.screenTime.source === 'manual'
                    ? { ...cur.screenTime, totalMins: res.dailyLog.phoneMinsManual }
                    : cur.screenTime,
                latestBodyweightKg: res.dailyLog.bodyweightKg ?? cur.latestBodyweightKg,
              }
            : cur,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      void queryClient.invalidateQueries({ queryKey: ['day-dossier', date] });
    },
  });

  const habitLogMutation = useMutation({
    mutationFn: ({
      habitId,
      payload,
    }: {
      habitId: string;
      payload: { date: string; value?: number; completed?: boolean };
    }) => api.logHabit(habitId, payload),
    onMutate: async ({ habitId, payload }) => {
      await queryClient.cancelQueries({ queryKey: todayKey });
      const prev = queryClient.getQueryData<TodayPayloadDto>(todayKey);
      if (prev) {
        queryClient.setQueryData<TodayPayloadDto>(todayKey, {
          ...prev,
          habits: prev.habits.map((h) => {
            if (h.id !== habitId) return h;
            const wasDone = Boolean(h.log?.completed);
            const nextVal =
              payload.value !== undefined ? payload.value : payload.completed ? h.targetValue : 0;
            const nextCompleted =
              payload.completed !== undefined ? payload.completed : nextVal >= h.targetValue;
            const curStreak = h.streak ?? 0;
            const nextStreak =
              nextCompleted && !wasDone
                ? curStreak + 1
                : !nextCompleted && wasDone
                  ? Math.max(0, curStreak - 1)
                  : curStreak;
            return {
              ...h,
              streak: nextStreak,
              log: {
                id: h.log?.id ?? `optimistic-${habitId}`,
                value: nextVal,
                completed: nextCompleted,
                targetSnapshot: h.targetValue,
              },
            };
          }),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(todayKey, ctx.prev);
    },
    onSuccess: (res, { habitId }) => {
      queryClient.setQueryData<TodayPayloadDto>(todayKey, (cur) =>
        cur
          ? {
              ...cur,
              habits: cur.habits.map((h) =>
                h.id === habitId
                  ? {
                      ...h,
                      log: {
                        id: res.log.id,
                        value: res.log.value,
                        completed: res.log.completed,
                        targetSnapshot: h.targetValue,
                      },
                    }
                  : h,
              ),
            }
          : cur,
      );
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      void queryClient.invalidateQueries({ queryKey: ['day-dossier', date] });
    },
  });

  const createHabitMutation = useMutation({
    mutationFn: api.createHabit,
    onSuccess: invalidateToday,
  });

  const deleteHabitMutation = useMutation({
    mutationFn: (habitId: string) => api.deleteHabit(habitId),
    onMutate: async (habitId) => {
      await queryClient.cancelQueries({ queryKey: todayKey });
      const prev = queryClient.getQueryData<TodayPayloadDto>(todayKey);
      if (prev) {
        queryClient.setQueryData<TodayPayloadDto>(todayKey, {
          ...prev,
          habits: prev.habits.filter((h) => h.id !== habitId),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(todayKey, ctx.prev);
    },
    onSuccess: () => {
      invalidateToday();
      void queryClient.invalidateQueries({ queryKey: ['insights'] });
    },
  });

  const createTaskMutation = useMutation({
    mutationFn: api.createTask,
    onSuccess: (res) => {
      queryClient.setQueryData<TodayPayloadDto>(todayKey, (cur) => {
        if (!cur) return cur;
        const created = res.task;
        if (created.scheduledDate !== date) return cur;
        if (created.isTop3 && cur.top3.length < 3) {
          return { ...cur, top3: [...cur.top3, created] };
        }
        return { ...cur, todayTasks: [...cur.todayTasks, created] };
      });
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({ taskId, patch }: { taskId: string; patch: Record<string, unknown> }) =>
      api.updateTask(taskId, patch),
    onMutate: async ({ taskId, patch }) => {
      await queryClient.cancelQueries({ queryKey: todayKey });
      const prev = queryClient.getQueryData<TodayPayloadDto>(todayKey);
      if (prev) {
        const applyPatch = (t: TodayPayloadDto['top3'][number]) =>
          t.id === taskId ? { ...t, ...patch } : t;

        let nextTop3 = prev.top3.map(applyPatch);
        let nextToday = prev.todayTasks.map(applyPatch);

        const removingFromToday =
          patch.status === 'dropped' || patch.scheduledDate === null;

        if (removingFromToday) {
          nextTop3 = nextTop3.filter((t) => t.id !== taskId);
          nextToday = nextToday.filter((t) => t.id !== taskId);
        } else if ('isTop3' in patch) {
          if (patch.isTop3 === true) {
            const target = prev.todayTasks.find((t) => t.id === taskId);
            if (target && prev.top3.length < 3) {
              nextToday = nextToday.filter((t) => t.id !== taskId);
              nextTop3 = [...nextTop3, { ...target, ...patch, isTop3: true }];
            }
          } else if (patch.isTop3 === false) {
            const target = prev.top3.find((t) => t.id === taskId);
            if (target) {
              nextTop3 = nextTop3.filter((t) => t.id !== taskId);
              nextToday = [{ ...target, ...patch, isTop3: false }, ...nextToday];
            }
          }
        }

        queryClient.setQueryData<TodayPayloadDto>(todayKey, {
          ...prev,
          top3: nextTop3,
          todayTasks: nextToday,
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(todayKey, ctx.prev);
    },
    onSuccess: (res) => {
      if (res.spawnedTask) {
        void invalidateToday();
      }
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      void queryClient.invalidateQueries({ queryKey: ['day-dossier', date] });
    },
  });

  const startSleepMutation = useMutation({
    mutationFn: async ({
      targetDate,
      sleepStart,
      previousTargetDate,
    }: {
      targetDate: string;
      sleepStart: string;
      previousTargetDate?: string | null;
    }) => {
      if (previousTargetDate && previousTargetDate !== targetDate) {
        await api.upsertDailyLog(previousTargetDate, {
          sleepStart: null,
          sleepEnd: null,
          sleepQuality: null,
        });
      }
      return api.upsertDailyLog(targetDate, {
        sleepStart,
        sleepEnd: null,
        sleepQuality: null,
      });
    },
    onSuccess: async () => {
      setSleepModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const completeSleepMutation = useMutation({
    mutationFn: ({
      targetDate,
      sleepStart,
      sleepEnd,
      sleepQuality,
    }: {
      targetDate: string;
      sleepStart: string;
      sleepEnd: string;
      sleepQuality: number;
    }) =>
      api.upsertDailyLog(targetDate, {
        sleepStart,
        sleepEnd,
        sleepQuality,
      }),
    onSuccess: async () => {
      setWakeModalOpen(false);
      setDismissedWakeKey(null);
      await queryClient.invalidateQueries({ queryKey: ['today'] });
      await queryClient.invalidateQueries({ queryKey: ['calendar'] });
    },
  });

  const cancelSleepMutation = useMutation({
    mutationFn: (targetDate: string) =>
      api.upsertDailyLog(targetDate, {
        sleepStart: null,
        sleepEnd: null,
        sleepQuality: null,
      }),
    onSuccess: async () => {
      setWakeModalOpen(false);
      setDismissedWakeKey(null);
      await queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const activeSleep = todayQuery.data?.activeSleep ?? null;
  const dayResetHour = todayQuery.data?.settings.dayResetHour ?? 4;

  const nowDate = useMemo(() => new Date(clockTick), [clockTick]);
  const dayPeriod = getDayPeriod(nowDate, dayResetHour);
  const remainingMins = getRemainingDayMinutes(nowDate, dayResetHour);
  const remainingHrs = Math.max(1, Math.ceil(remainingMins / 60));

  // Automatically open Good Morning wake check-in when an active sleep session is ready
  useEffect(() => {
    if (!activeSleep || wakeModalOpen) return;
    const key = `${activeSleep.date}|${activeSleep.sleepStart}`;
    if (dismissedWakeKey === key) return;
    const bedLocal = parseWallClockUtcToLocal(activeSleep.sleepStart);
    if (!bedLocal) return;
    if (shouldPromptMorningCheckin(bedLocal, activeSleep.date, new Date(), dayResetHour)) {
      setWakeModalOpen(true);
    }
  }, [activeSleep, dayResetHour, dismissedWakeKey, wakeModalOpen]);

  const isViewingToday = true;

  if (todayQuery.isLoading) {
    return (
      <div className="p-4 sm:p-6 lg:p-7 max-w-7xl mx-auto space-y-4">
        <div className="h-14 rounded-2xl well animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 space-y-4">
            <div className="h-24 rounded-2xl well animate-pulse" />
            <div className="h-80 rounded-2xl well animate-pulse" />
          </div>
          <div className="lg:col-span-4 h-[420px] rounded-2xl well animate-pulse" />
        </div>
      </div>
    );
  }

  if (todayQuery.isError || !todayQuery.data) {
    return (
      <div className="p-6 max-w-xl mx-auto">
        <div className="obsidian-tile p-6 space-y-2 text-center">
          <h2 className="os-display text-base">Unable to load Today</h2>
          <p className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
            {todayQuery.error instanceof Error ? todayQuery.error.message : 'Check API server connection.'}
          </p>
        </div>
      </div>
    );
  }

  const data = todayQuery.data;
  const top3Done = data.top3.filter((t) => t.status === 'done').length;
  const scheduledHabits = data.habits.filter((h) => h.isScheduledToday);
  const habitsDone = scheduledHabits.filter((h) => h.log?.completed).length;
  const sleepMins = calculateSleepMinutes(data.dailyLog.sleepStart, data.dailyLog.sleepEnd);

  const liveScoreInput = {
    top3Done,
    top3Total: data.top3.length,
    habitsDone,
    habitsTotal: scheduledHabits.length,
    sleepLogged: sleepMins != null && sleepMins > 0,
    waterMl: data.dailyLog.waterMl ?? 0,
    waterTargetMl: data.settings.waterTargetMl ?? 2500,
    shutdownDone: data.dailyLog.shutdownDone,
    focusMins: data.todayFocusMins,
  };
  const dailyCompletionPct = computeDailyScore(liveScoreInput);
  const liveTier = computeDayTier(liveScoreInput, dailyCompletionPct);
  const highlightShutdown =
    !data.dailyLog.shutdownDone &&
    (dayPeriod === 'evening' || (data.top3.length > 0 && top3Done === data.top3.length));
  const yesterdayDate = data.yesterdayDate ?? addDays(date, -1);
  const streak = data.momentum?.activeStreak ?? 0;
  const momentum14d = data.momentum?.momentum14dPct ?? 0;
  const top3AlreadyHasNext = Boolean(
    data.yesterdayNext &&
      data.top3.some((t) => t.title.toLowerCase() === data.yesterdayNext!.toLowerCase()),
  );

  return (
    <div className="flex flex-col min-h-full">
      {/* Top Utility Strip (Locked strictly to Today — minimal & calm) */}
      <header
        style={{
          borderBottom: '1px solid var(--os-border)',
          background: 'var(--os-header)',
          boxShadow: '0 8px 24px -16px rgba(0, 0, 0, 0.85)',
        }}
        className="sticky top-0 z-20 px-4 sm:px-6 lg:px-7 py-3.5 relative"
      >
        {/* Mobile edge-to-edge daily score hairline */}
        <div
          className="sm:hidden absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden"
          style={{ background: 'var(--os-well-bg)' }}
        >
          <div
            className="h-full progress-fill"
            style={{ width: `${dailyCompletionPct}%`, borderRadius: 0 }}
          />
        </div>
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Pure Today Date Title (Zero date steppers) */}
            <div className="flex items-center gap-2.5">
              <h1 className="os-display text-[17px] sm:text-lg" style={{ color: 'var(--os-ink)' }}>
                {formatReadableDate(date)}
              </h1>

              {/* Compact Anti-Guilt Streak · 14D Momentum Pill */}
              {(streak > 0 || momentum14d > 0) && (
                <span
                  className="os-mono text-[11px] px-2.5 py-0.5 rounded-full well inline-flex items-center gap-1.5"
                  style={{ color: 'var(--os-ink-secondary)' }}
                  title={`Active streak: ${streak}d · 14-day momentum: ${momentum14d}%`}
                >
                  <Flame className="w-3 h-3" style={{ color: streak > 0 ? 'var(--os-signal)' : 'var(--os-ink-dim)' }} />
                  <strong style={{ color: 'var(--os-ink)' }}>{streak}d</strong>
                  <span style={{ color: 'var(--os-ink-dim)' }}>·</span>
                  <span>{momentum14d}%</span>
                </span>
              )}

              {/* Subtle Evening Time-Left Whisper */}
              {dayPeriod === 'evening' && !data.dailyLog.shutdownDone && (
                <span
                  className="hidden md:inline os-mono text-[10.5px]"
                  style={{ color: 'var(--os-ink-dim)' }}
                  title={`Resets at ${dayResetHour === 0 ? '12:00 AM' : `${dayResetHour}:00 AM`}`}
                >
                  {remainingHrs}h left
                </span>
              )}
            </div>

            {/* Upcoming 14-day Deadline Countdown Pills */}
            {data.deadlines.length > 0 && (
              <div className="hidden lg:flex flex-wrap items-center gap-1.5 text-[11px]">
                {data.deadlines.slice(0, 3).map((d) => {
                  const urgent = d.daysLeft <= 4;
                  return (
                    <span
                      key={`${d.kind}-${d.id}`}
                      className="os-mono px-2.5 py-1 rounded-full well"
                      style={
                        urgent
                          ? { borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }
                          : { color: 'var(--os-ink-muted)' }
                      }
                    >
                      {d.title.length > 20 ? `${d.title.slice(0, 20)}…` : d.title} ·{' '}
                      <span style={{ color: urgent ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}>
                        {d.daysLeft < 0
                          ? `${Math.abs(d.daysLeft)}d late`
                          : d.daysLeft === 0
                            ? 'due today'
                            : `${d.daysLeft}d`}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Unified Daily Signal Progress Meter */}
            <div
              className="hidden sm:flex items-center gap-2.5 px-3 py-1.5 well"
              title={`Daily Signal ${dailyCompletionPct}% · Top 3 (${top3Done}/${data.top3.length}) · Habits (${habitsDone}/${scheduledHabits.length}) · Vitals · Shutdown`}
            >
              <div className="w-20 lg:w-24 h-1.5 progress-track">
                <div
                  className="h-full progress-fill"
                  style={{ width: `${dailyCompletionPct}%` }}
                />
              </div>
              <span className="os-mono text-[11px] font-medium" style={{ color: 'var(--os-ink-secondary)' }}>
                {dailyCompletionPct}%
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="md:hidden os-snap p-2 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenShutdown}
              className={`os-snap px-3.5 py-2 text-xs font-semibold cursor-pointer flex items-center gap-2 ${
                data.dailyLog.shutdownDone
                  ? 'shadow-settled'
                  : highlightShutdown
                    ? 'chrome-btn'
                    : 'well well-interactive'
              }`}
              style={{
                borderRadius: 'var(--os-radius-sm)',
                color: data.dailyLog.shutdownDone
                  ? 'var(--os-ink-secondary)'
                  : highlightShutdown
                    ? undefined
                    : 'var(--os-ink-secondary)',
              }}
            >
              {data.dailyLog.shutdownDone ? (
                <>
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--os-ink)' }} />
                  <span>Day Sealed</span>
                </>
              ) : (
                <>
                  <span>Shutdown</span>
                  <span className="os-mono text-[11px] opacity-60">60s</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main 12-Col Asymmetric Bento Grid (8-col Workspace + 4-col Quiet Scratchpad Rail) */}
      <div className="p-4 sm:p-6 lg:p-7 max-w-7xl w-full mx-auto space-y-4">
        <MorningBriefBanner
          date={date}
          yesterdayDate={yesterdayDate}
          dayPeriod={dayPeriod}
          todayTier={liveTier}
          yesterdayNext={data.yesterdayNext ?? ''}
          missedYesterday={Boolean(data.momentum?.missedYesterday)}
          yesterdayShutdownDone={Boolean(data.momentum?.yesterdayShutdownDone)}
          canPinTop3={data.top3.length < 3}
          top3AlreadyHasNext={top3AlreadyHasNext}
          top3Titles={data.top3.map((t) => t.title)}
          top3Ids={data.top3.map((t) => t.id)}
          signals={data.signals}
          morningBrief={data.morningBrief ?? briefQuery.data?.brief ?? null}
          briefLoading={briefQuery.isFetching || refreshBriefMutation.isPending}
          onRefreshBrief={() => refreshBriefMutation.mutate()}
          onPinAsTop3={async (title, existingTaskId) => {
            if (existingTaskId) {
              await updateTaskMutation.mutateAsync({
                taskId: existingTaskId,
                patch: { scheduledDate: date, isTop3: true, status: 'todo' },
              });
            } else {
              await createTaskMutation.mutateAsync({
                title,
                listName: 'Inbox',
                scheduledDate: date,
                isTop3: true,
                notesMd: '',
              });
            }
          }}
          onStartFocus={(label, openZen = false) =>
            startFocus({
              label,
              pomodoroMins: data.settings.pomodoroMins,
              openZen,
            })
          }
          onReviewYesterday={onReviewYesterday}
          onOpenCoachPrompt={onOpenCoachPrompt}
          onStartVoiceRitual={onStartVoiceRitual}
          onOpenWeeklyReset={onOpenWeeklyReset}
          onTriageStuckTask={async (taskId, action) => {
            if (action === 'backlog') {
              await updateTaskMutation.mutateAsync({
                taskId,
                patch: { scheduledDate: null, isTop3: false },
              });
            } else {
              await updateTaskMutation.mutateAsync({
                taskId,
                patch: { status: 'dropped', isTop3: false },
              });
            }
          }}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left + Center Workspace (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            <VitalsStrip
              date={date}
              isViewingToday={isViewingToday}
              dayResetHour={dayResetHour}
              dailyLog={data.dailyLog}
              activeSleep={data.activeSleep}
              latestBodyweightKg={data.latestBodyweightKg}
              bodyweight7dAvg={data.bodyweight7dAvg ?? null}
              todayFocusMins={data.todayFocusMins}
              sleepTrend={data.sleepTrend ?? null}
              weightUnit={data.settings.weightUnit}
              waterTargetMl={data.settings.waterTargetMl ?? 2500}
              screenTimeSource={data.screenTime.source}
              onPatchDailyLog={(patch) => dailyLogMutation.mutate(patch)}
              onOpenGoingToSleep={(editing = false) => {
                setEditingSleepStart(editing);
                setSleepModalOpen(true);
              }}
              onOpenWakeCheckin={() => setWakeModalOpen(true)}
              onCancelSleep={() => {
                if (data.activeSleep) {
                  cancelSleepMutation.mutate(data.activeSleep.date);
                }
              }}
            />

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              <div className="xl:col-span-7">
                <ExecutionBento
                  date={date}
                  top3={data.top3}
                  todayTasks={data.todayTasks}
                  todayFocusMins={data.todayFocusMins}
                  pomodoroMins={data.settings.pomodoroMins}
                  onCreateTask={async (payload) => {
                    await createTaskMutation.mutateAsync(payload);
                  }}
                  onUpdateTask={async (taskId, patch) => {
                    await updateTaskMutation.mutateAsync({ taskId, patch });
                  }}
                  onShrinkTaskWithCoach={
                    onOpenCoachPrompt
                      ? (task) =>
                          onOpenCoachPrompt(
                            `My task "${task.title}" has rolled over ${task.rolloverCount} times. Help me shrink it into one concrete 15-minute starter step, or decide if I should defer or drop it.`,
                          )
                      : undefined
                  }
                />
              </div>

              <div className="xl:col-span-5">
                <HabitStacks
                  date={date}
                  habits={data.habits}
                  onLogHabit={(habitId, payload) => habitLogMutation.mutate({ habitId, payload })}
                  onCreateHabit={async (payload) => {
                    await createHabitMutation.mutateAsync({
                      ...payload,
                      scheduleDays: [1, 2, 3, 4, 5, 6, 7],
                      autoSource: 'manual',
                    });
                  }}
                  onDeleteHabit={(habitId) => deleteHabitMutation.mutate(habitId)}
                />
              </div>
            </div>
          </div>

          {/* Right Writing Rail (4 cols, quiet Plane 2B sidecar) */}
          <div className="lg:col-span-4 lg:self-stretch">
            <ScratchpadRail
              date={date}
              dayPeriod={dayPeriod}
              dailyLog={data.dailyLog}
              onSaveDailyLog={async (patch) => {
                await dailyLogMutation.mutateAsync(patch);
              }}
              onPromoteToTask={async (title) => {
                await createTaskMutation.mutateAsync({
                  title,
                  listName: 'Inbox',
                  scheduledDate: date,
                  isTop3: false,
                  notesMd: '',
                });
              }}
              onPromoteToVault={async (title, contentMd) => {
                await api.createVaultNote({
                  title,
                  contentMd,
                  tags: ['scratchpad'],
                  pinned: false,
                });
              }}
            />
          </div>
        </div>
      </div>

      <GoingToSleepModal
        open={sleepModalOpen}
        isEditing={editingSleepStart}
        initialBedtimeIso={editingSleepStart ? data.activeSleep?.sleepStart : null}
        saving={startSleepMutation.isPending}
        onClose={() => setSleepModalOpen(false)}
        onConfirm={({ targetDate, sleepStart }) =>
          startSleepMutation.mutate({
            targetDate,
            sleepStart,
            previousTargetDate: data.activeSleep?.date ?? null,
          })
        }
      />

      <WakeCheckinModal
        open={wakeModalOpen}
        session={data.activeSleep}
        saving={completeSleepMutation.isPending}
        onLater={() => {
          if (data.activeSleep) {
            setDismissedWakeKey(`${data.activeSleep.date}|${data.activeSleep.sleepStart}`);
          }
          setWakeModalOpen(false);
        }}
        onConfirm={(payload) => completeSleepMutation.mutate(payload)}
      />
    </div>
  );
}
