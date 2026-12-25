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
      <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-3">
        <div className="h-12 rounded-xl well animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 space-y-3">
            <div className="h-24 rounded-2xl well animate-pulse" />
            <div className="h-72 rounded-2xl well animate-pulse" />
          </div>
          <div className="lg:col-span-4 h-96 rounded-2xl well animate-pulse" />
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

  return (
    <div className="flex flex-col min-h-full">
      {/* Top Utility Strip */}
      <header
        style={{
          borderBottom: '1px solid var(--os-border)',
          background: 'var(--os-sidebar)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
        }}
        className="sticky top-0 z-20 px-4 sm:px-6 py-3"
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeDate(addDays(date, -1))}
                aria-label="Previous day"
                className="os-snap p-1.5 well cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <h1 className="os-display text-base sm:text-lg px-1.5">
                {formatReadableDate(date)}
              </h1>
              <button
                type="button"
                onClick={() => onChangeDate(addDays(date, 1))}
                aria-label="Next day"
                className="os-snap p-1.5 well cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {!isViewingToday && (
                <button
                  type="button"
                  onClick={() => onChangeDate(logicalToday)}
                  className="os-snap os-mono text-xs px-2 py-1 well cursor-pointer"
                  style={{ color: 'var(--os-shine-bright)', borderColor: 'var(--os-shine-rim)' }}
                >
                  Today
                </button>
              )}
            </div>

            {/* Upcoming 14-day Deadline Countdown Pills */}
            {data.deadlines.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {data.deadlines.slice(0, 3).map((d) => {
                  const urgent = d.daysLeft <= 4;
                  return (
                    <span
                      key={`${d.kind}-${d.id}`}
                      className="os-mono px-2.5 py-0.5 rounded-full well"
                      style={
                        urgent
                          ? { borderColor: 'var(--os-shine-rim)', color: 'var(--os-ink)' }
                          : { color: 'var(--os-ink-muted)' }
                      }
                    >
                      {d.title.length > 20 ? `${d.title.slice(0, 20)}…` : d.title} ·{' '}
                      <span style={urgent ? { color: 'var(--os-shine-bright)' } : undefined}>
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="md:hidden os-snap p-2 well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenShutdown}
              className={`os-snap px-3.5 py-1.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                data.dailyLog.shutdownDone ? 'well' : 'chrome-btn'
              }`}
              style={{
                borderRadius: 'var(--os-radius-sm)',
                borderColor: data.dailyLog.shutdownDone ? 'var(--os-shine-rim)' : undefined,
              }}
            >
              {data.dailyLog.shutdownDone ? (
                <>
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--os-shine-bright)' }} />
                  <span>Shutdown Done</span>
                </>
              ) : (
                <>
                  <span>Start Shutdown</span>
                  <span className="os-mono opacity-65">60s</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main 12-Col Asymmetric Bento Grid (8-col Workspace + 4-col Scratchpad Rail) */}
      <div className="p-4 sm:p-6 max-w-7xl w-full mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* Left + Center Workspace (8 cols) */}
          <div className="lg:col-span-8 space-y-3">
            <VitalsStrip
              date={date}
              dailyLog={data.dailyLog}
              latestBodyweightKg={data.latestBodyweightKg}
              weightUnit={data.settings.weightUnit}
              screenTimeSource={data.screenTime.source}
              onPatchDailyLog={(patch) => dailyLogMutation.mutate(patch)}
            />

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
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

          {/* Right Writing Rail (4 cols, full height) */}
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
