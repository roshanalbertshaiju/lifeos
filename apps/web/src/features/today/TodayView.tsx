import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Moon, Sun } from 'lucide-react';
import { addDays, getLogicalDate } from '@daily-os/shared';
import { api } from '@/lib/api';
import { useTheme } from '@/app/ThemeProvider';
import { VitalsStrip } from './VitalsStrip';
import { ExecutionBento } from './ExecutionBento';
import { HabitStacks } from './HabitStacks';
import { ScratchpadRail } from './ScratchpadRail';

interface TodayViewProps {
  date: string;
  onChangeDate: (date: string) => void;
  onOpenShutdown: () => void;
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

export function TodayView({ date, onChangeDate, onOpenShutdown }: TodayViewProps) {
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();

  const todayQuery = useQuery({
    queryKey: ['today', date],
    queryFn: () => api.getToday(date),
  });

  const invalidateToday = () => queryClient.invalidateQueries({ queryKey: ['today', date] });

  const dailyLogMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.upsertDailyLog(date, patch),
    onSuccess: invalidateToday,
  });

  const habitLogMutation = useMutation({
    mutationFn: ({ habitId, payload }: { habitId: string; payload: { date: string; value?: number; completed?: boolean } }) =>
      api.logHabit(habitId, payload),
    onSuccess: invalidateToday,
  });

  const createHabitMutation = useMutation({
    mutationFn: api.createHabit,
    onSuccess: invalidateToday,
  });

  const createTaskMutation = useMutation({
    mutationFn: api.createTask,
    onSuccess: invalidateToday,
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({ taskId, patch }: { taskId: string; patch: Record<string, unknown> }) =>
      api.updateTask(taskId, patch),
    onSuccess: invalidateToday,
  });

  const logicalToday = getLogicalDate(new Date(), todayQuery.data?.settings.dayResetHour ?? 4);
  const isViewingToday = date === logicalToday;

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
  const totalCoreUnits = data.top3.length + scheduledHabits.length;
  const completedCoreUnits = top3Done + habitsDone;
  const dailyCompletionPct =
    totalCoreUnits > 0 ? Math.round((completedCoreUnits / totalCoreUnits) * 100) : 0;

  return (
    <div className="flex flex-col min-h-full">
      {/* Top Utility Strip */}
      <header
        style={{
          borderBottom: '1px solid var(--os-border)',
          background: 'var(--os-header)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          boxShadow: '0 8px 24px -16px rgba(0, 0, 0, 0.85)',
        }}
        className="sticky top-0 z-20 px-4 sm:px-6 lg:px-7 py-3.5 relative"
      >
        {/* Mobile edge-to-edge daily progress hairline */}
        {totalCoreUnits > 0 && (
          <div
            className="sm:hidden absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden"
            style={{ background: 'var(--os-well-bg)' }}
          >
            <div
              className="h-full progress-fill"
              style={{ width: `${dailyCompletionPct}%`, borderRadius: 0 }}
            />
          </div>
        )}
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Date Stepper */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeDate(addDays(date, -1))}
                aria-label="Previous day"
                className="os-snap p-1.5 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h1 className="os-display text-[17px] sm:text-lg px-2" style={{ color: 'var(--os-ink)' }}>
                {formatReadableDate(date)}
              </h1>
              <button
                type="button"
                onClick={() => onChangeDate(addDays(date, 1))}
                aria-label="Next day"
                className="os-snap p-1.5 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {!isViewingToday && (
                <button
                  type="button"
                  onClick={() => onChangeDate(logicalToday)}
                  className="os-snap os-mono text-[11px] px-2.5 py-1 well well-interactive cursor-pointer ml-1"
                  style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
                >
                  Today
                </button>
              )}
            </div>

            {/* Upcoming 14-day Deadline Countdown Pills */}
            {data.deadlines.length > 0 && (
              <div className="hidden sm:flex flex-wrap items-center gap-1.5 text-[11px]">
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

          <div className="flex items-center gap-3">
            {/* Minimalist Daily Completion Progress Meter */}
            {totalCoreUnits > 0 && (
              <div
                className="hidden sm:flex items-center gap-2.5 px-3 py-1.5 well"
                title={`${completedCoreUnits} of ${totalCoreUnits} daily priorities & habits cleared`}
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
            )}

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
                data.dailyLog.shutdownDone ? 'shadow-settled' : 'chrome-btn'
              }`}
              style={{
                borderRadius: 'var(--os-radius-sm)',
                color: data.dailyLog.shutdownDone ? 'var(--os-ink-secondary)' : undefined,
              }}
            >
              {data.dailyLog.shutdownDone ? (
                <>
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--os-ink)' }} />
                  <span>Shutdown Done</span>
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
      <div className="p-4 sm:p-6 lg:p-7 max-w-7xl w-full mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left + Center Workspace (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            <VitalsStrip
              date={date}
              dailyLog={data.dailyLog}
              latestBodyweightKg={data.latestBodyweightKg}
              weightUnit={data.settings.weightUnit}
              screenTimeSource={data.screenTime.source}
              onPatchDailyLog={(patch) => dailyLogMutation.mutate(patch)}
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
                />
              </div>
            </div>
          </div>

          {/* Right Writing Rail (4 cols, quiet Plane 2B sidecar) */}
          <div className="lg:col-span-4 lg:self-stretch">
            <ScratchpadRail
              date={date}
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
    </div>
  );
}
