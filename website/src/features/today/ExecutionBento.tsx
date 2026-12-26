import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Maximize2, Play, Plus, Sparkles, Star, Square } from 'lucide-react';
import { parseQuickTaskInput } from '@daily-os/shared/domain';
import type { TaskDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useFocusTimer, useFocusTimerActions } from '@/app/FocusTimerProvider';

interface ExecutionBentoProps {
  date: string;
  top3: TaskDto[];
  todayTasks: TaskDto[];
  todayFocusMins: number;
  pomodoroMins: number;
  onCreateTask: (payload: {
    title: string;
    listName: string;
    scheduledDate: string;
    isTop3: boolean;
  }) => Promise<void>;
  onUpdateTask: (taskId: string, patch: Record<string, unknown>) => Promise<void>;
  onShrinkTaskWithCoach?: (task: TaskDto) => void;
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function FocusTimerBar({
  defaultTask,
  pomodoroMins,
}: {
  defaultTask: TaskDto | null;
  pomodoroMins: number;
}) {
  const {
    state: focus,
    elapsedSec,
    displaySec,
    startFocus,
    togglePause,
    setMode,
    setZenOpen,
    completeAndLog,
    discard,
    isLogging,
  } = useFocusTimer();

  const defaultLabel = defaultTask?.title ?? 'Deep Work';
  const focusProgressPct =
    focus.active && focus.mode === 'pomodoro' && focus.targetSec > 0
      ? Math.min(100, Math.round((elapsedSec / focus.targetSec) * 100))
      : 0;

  return (
    <div
      className="relative overflow-hidden well px-3.5 py-2.5"
      style={{
        borderColor: focus.active ? 'var(--os-border-strong)' : undefined,
      }}
    >
      {focus.active && focus.mode === 'pomodoro' && (
        <div
          className="absolute top-0 left-0 h-[2px] progress-fill"
          style={{ width: `${focusProgressPct}%` }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${focus.running ? 'animate-pulse' : ''}`}
            style={{
              background: focus.active ? 'var(--os-signal)' : 'var(--os-ink-dim)',
              boxShadow: focus.active ? '0 0 10px rgba(255,255,255,0.4)' : 'none',
            }}
          />
          <span
            className="truncate text-[13px] font-medium"
            style={{ color: focus.active ? 'var(--os-ink)' : 'var(--os-ink-muted)' }}
          >
            {focus.active ? focus.label : defaultTask ? `Next: ${defaultTask.title}` : 'Focus Timer'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMode(focus.mode === 'pomodoro' ? 'stopwatch' : 'pomodoro')}
            className="os-snap os-mono text-[11px] px-2 py-1 rounded-md cursor-pointer hover:bg-white/[0.06]"
            style={{
              color: 'var(--os-ink-muted)',
              border: '1px solid var(--os-border)',
            }}
            title="Toggle Pomodoro / Stopwatch"
          >
            {focus.mode === 'pomodoro' ? 'Pomo' : 'Watch'}
          </button>
          <span
            className="os-mono font-semibold text-[15px] min-w-[48px] text-right"
            style={{ color: 'var(--os-ink)' }}
          >
            {fmtClock(focus.active ? displaySec : pomodoroMins * 60)}
          </span>
          {!focus.active ? (
            <>
              <button
                type="button"
                onClick={() =>
                  startFocus({
                    taskId: defaultTask?.id ?? null,
                    projectId: defaultTask?.projectId ?? null,
                    label: defaultLabel,
                    pomodoroMins,
                  })
                }
                className="os-snap chrome-btn px-3 py-1 rounded-md text-xs font-semibold cursor-pointer"
              >
                Start
              </button>
              <button
                type="button"
                onClick={() =>
                  startFocus({
                    taskId: defaultTask?.id ?? null,
                    projectId: defaultTask?.projectId ?? null,
                    label: defaultLabel,
                    pomodoroMins,
                    openZen: true,
                  })
                }
                title="Start Focus in full-screen Zen Mode"
                className="os-snap p-1.5 rounded-md well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={togglePause}
                className="os-snap chrome-btn px-3 py-1 rounded-md text-xs font-semibold cursor-pointer"
              >
                {focus.running ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                disabled={isLogging}
                onClick={() => void completeAndLog()}
                className="os-snap px-2.5 py-1 rounded-md cursor-pointer font-medium hover:bg-white/[0.06]"
                style={{
                  color: 'var(--os-ink-secondary)',
                  border: '1px solid var(--os-border-strong)',
                }}
                title="Finish and log minutes to Focus Sessions"
              >
                Log
              </button>
              <button
                type="button"
                onClick={() => setZenOpen(true)}
                title="Expand Focus Zen Mode"
                className="os-snap p-1 rounded-md hover:bg-white/[0.06] cursor-pointer"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={discard}
                className="os-snap p-1 rounded-md hover:bg-white/[0.06] cursor-pointer"
                style={{ color: 'var(--os-ink-dim)' }}
                title="Discard timer"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function ExecutionBento({
  date,
  top3,
  todayTasks,
  todayFocusMins,
  pomodoroMins,
  onCreateTask,
  onUpdateTask,
  onShrinkTaskWithCoach,
}: ExecutionBentoProps) {
  const [quickTask, setQuickTask] = useState('');
  const [quickTop3, setQuickTop3] = useState('');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [triageTaskId, setTriageTaskId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { startFocus } = useFocusTimerActions();

  const top3Done = top3.filter((t) => t.status === 'done').length;

  const handleAddTop3 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTop3.trim()) return;
    setErrorMsg(null);
    try {
      const parsed = parseQuickTaskInput(quickTop3, date);
      await onCreateTask({
        title: parsed.title,
        listName: parsed.listName,
        scheduledDate: date,
        isTop3: true,
      });
      setQuickTop3('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add Top 3 task');
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTask.trim()) return;
    setErrorMsg(null);
    try {
      const parsed = parseQuickTaskInput(quickTask, date);
      await onCreateTask({
        title: parsed.title,
        listName: parsed.listName,
        scheduledDate: parsed.scheduledDate ?? date,
        isTop3: parsed.isTop3,
      });
      setQuickTask('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add task');
    }
  };

  const toggleComplete = (t: TaskDto) => {
    void onUpdateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' });
  };

  const toggleTop3Pin = async (t: TaskDto) => {
    setErrorMsg(null);
    try {
      await onUpdateTask(t.id, { isTop3: !t.isTop3, scheduledDate: date });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Top 3 is full (max 3)');
    }
  };

  return (
    <div className="space-y-4">
      {/* Daily Top 3 Hero Monolith (Plane 3: Raised) */}
      <ObsidianTile variant="raised" className="p-5 space-y-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
              Daily Top 3
            </h2>
            <div className="flex items-center gap-2.5 text-[11px] os-mono">
              <span style={{ color: 'var(--os-ink-dim)' }}>{todayFocusMins}m focused</span>
              <span
                className="px-2 py-0.5 rounded-full well"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                {top3Done}/3
              </span>
            </div>
          </div>

          {/* 3-Segment Minimal Progress Track */}
          <div className="grid grid-cols-3 gap-1.5">
            {[0, 1, 2].map((slotIdx) => {
              const slotTask = top3[slotIdx];
              const slotDone = slotTask?.status === 'done';
              return (
                <div key={slotIdx} className="h-1 progress-track">
                  <div
                    className="h-full progress-fill"
                    style={{ width: slotDone ? '100%' : '0%' }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div
            className="text-xs px-3 py-2 well"
            style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
          >
            {errorMsg}
          </div>
        )}

        <div className="space-y-2">
          {top3.map((t, index) => {
            const done = t.status === 'done';
            return (
              <div key={t.id} className="space-y-1.5">
              <div
                className={`group flex items-center justify-between gap-2.5 px-3.5 py-3 ${
                  done ? 'shadow-settled os-complete-pulse' : 'shadow-item'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleComplete(t)}
                  className="os-snap flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span
                    className="os-mono text-[11px] shrink-0 w-4"
                    style={{ color: done ? 'var(--os-ink-dim)' : 'var(--os-ink-muted)' }}
                  >
                    0{index + 1}
                  </span>
                  <span
                    className="w-[18px] h-[18px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors"
                    style={
                      done
                        ? {
                            background: 'var(--os-inset-active)',
                            border: '1px solid var(--os-border-strong)',
                            color: 'var(--os-ink)',
                          }
                        : {
                            background: 'var(--os-well-bg)',
                            border: '1.5px solid var(--os-border-strong)',
                            boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.75)',
                          }
                    }
                  >
                    {done && <Check className="w-3 h-3" strokeWidth={2.5} />}
                  </span>
                  <span
                    className={`text-[13.5px] leading-snug truncate ${
                      done ? 'line-through' : 'font-medium'
                    }`}
                    style={{ color: done ? 'var(--os-ink-dim)' : 'var(--os-ink)' }}
                  >
                    {t.title}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {t.rolloverCount >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (t.rolloverCount >= 3 && !done) {
                          setTriageTaskId((cur) => (cur === t.id ? null : t.id));
                        }
                      }}
                      className={`os-mono text-[11px] px-1.5 py-0.5 rounded well ${
                        t.rolloverCount >= 3 && !done ? 'well-interactive cursor-pointer' : ''
                      }`}
                      title={
                        t.rolloverCount >= 3 && !done
                          ? `Rolled over ${t.rolloverCount}× — click to shrink, defer, or drop`
                          : `Rolled over ${t.rolloverCount} times`
                      }
                      style={{
                        borderColor: 'var(--os-border-strong)',
                        color: t.rolloverCount >= 3 && !done ? 'var(--os-ink)' : 'var(--os-ink-secondary)',
                      }}
                    >
                      ×{t.rolloverCount}
                    </button>
                  )}
                  <span
                    className="hidden sm:inline text-[11px] mr-0.5 max-w-[92px] truncate"
                    title={t.projectTitle || t.listName}
                    style={{ color: 'var(--os-ink-dim)' }}
                  >
                    {t.projectTitle || t.listName}
                  </span>
                  {!done && (
                    <button
                      type="button"
                      onClick={() =>
                        startFocus({
                          taskId: t.id,
                          projectId: t.projectId,
                          label: t.title,
                          pomodoroMins,
                        })
                      }
                      title="Start Focus Timer on this task"
                      className="os-snap p-1.5 rounded-md opacity-55 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
                      style={{ color: 'var(--os-ink-secondary)' }}
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleTop3Pin(t)}
                    title="Unpin from Top 3"
                    className="os-snap p-1.5 rounded-md opacity-40 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>
              </div>
              {triageTaskId === t.id && !done && (
                <div
                  key={`${t.id}-triage`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 well text-[11.5px]"
                  style={{ borderColor: 'var(--os-border-strong)' }}
                >
                  <span className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-muted)' }}>
                    Rolled {t.rolloverCount}× — break friction?
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onShrinkTaskWithCoach && (
                      <button
                        type="button"
                        onClick={() => {
                          setTriageTaskId(null);
                          onShrinkTaskWithCoach(t);
                        }}
                        className="os-snap chrome-btn px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Shrink</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTriageTaskId(null);
                        void onUpdateTask(t.id, { scheduledDate: null, isTop3: false });
                      }}
                      className="os-snap px-2 py-1 well well-interactive cursor-pointer os-mono text-[10.5px]"
                      style={{ color: 'var(--os-ink-secondary)' }}
                    >
                      Backlog
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTriageTaskId(null);
                        void onUpdateTask(t.id, { status: 'dropped', isTop3: false });
                      }}
                      className="os-snap px-2 py-1 well well-interactive cursor-pointer os-mono text-[10.5px]"
                      style={{ color: 'var(--os-ink-muted)' }}
                    >
                      Drop
                    </button>
                  </div>
                </div>
              )}
              </div>
            );
          })}

          {top3.length < 3 && (
            <form
              onSubmit={handleAddTop3}
              className="flex items-center gap-2.5 px-3.5 py-2.5 well well-interactive"
            >
              <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
              <input
                value={quickTop3}
                onChange={(e) => setQuickTop3(e.target.value)}
                placeholder={`Pin priority 0${top3.length + 1} for today...`}
                className="w-full bg-transparent text-[13.5px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                style={{ color: 'var(--os-ink)' }}
              />
            </form>
          )}
        </div>

        {/* Embedded Sculpted Focus Timer Bar (isolated leaf — ticks never re-render tasks) */}
        <FocusTimerBar
          defaultTask={top3.find((t) => t.status === 'todo') ?? null}
          pomodoroMins={pomodoroMins}
        />
      </ObsidianTile>

      {/* Today's Scheduled Tasks (Plane 2: Standard Monolith) */}
      <ObsidianTile className="p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
            Today&apos;s Tasks
          </h2>
          <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
            {todayTasks.filter((t) => t.status === 'done').length}/{todayTasks.length}
          </span>
        </div>

        <form
          onSubmit={handleAddTask}
          className="flex items-center gap-2.5 px-3.5 py-2.5 well well-interactive"
        >
          <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
          <input
            value={quickTask}
            onChange={(e) => setQuickTask(e.target.value)}
            placeholder="Add task (#work @tomorrow !top3)..."
            className="w-full bg-transparent text-[13.5px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
            style={{ color: 'var(--os-ink)' }}
          />
        </form>

        <div className="space-y-2">
          {todayTasks.length === 0 && (
            <p className="text-xs py-3 text-center" style={{ color: 'var(--os-ink-dim)' }}>
              No additional tasks scheduled today.
            </p>
          )}
          {todayTasks.map((t) => {
            const done = t.status === 'done';
            const expanded = expandedTaskId === t.id;
            const overdue = Boolean(t.scheduledDate && t.scheduledDate < date && !done);
            return (
              <div
                key={t.id}
                className={done ? 'shadow-settled' : 'shadow-item'}
              >
                <div className="group flex items-center justify-between gap-2.5 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleComplete(t)}
                    className="os-snap flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className="w-[17px] h-[17px] rounded-full flex items-center justify-center shrink-0 transition-colors"
                      style={
                        done
                          ? {
                              background: 'var(--os-inset-active)',
                              border: '1px solid var(--os-border-strong)',
                              color: 'var(--os-ink)',
                            }
                          : {
                              background: 'var(--os-well-bg)',
                              border: '1.5px solid var(--os-border-strong)',
                              boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.7)',
                            }
                      }
                    >
                      {done && <Check className="w-2.5 h-2.5" strokeWidth={2.6} />}
                    </span>
                    <span
                      className={`text-[13.5px] leading-snug truncate ${
                        done ? 'line-through' : ''
                      }`}
                      style={{ color: done ? 'var(--os-ink-dim)' : 'var(--os-ink)' }}
                    >
                      {t.title}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {t.rolloverCount >= 3 && !done && (
                      <button
                        type="button"
                        onClick={() => setTriageTaskId((cur) => (cur === t.id ? null : t.id))}
                        className="os-snap os-mono text-[10.5px] px-1.5 py-0.5 rounded well well-interactive cursor-pointer"
                        style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
                        title={`Rolled over ${t.rolloverCount}× — click to shrink, defer, or drop`}
                      >
                        ×{t.rolloverCount}
                      </button>
                    )}
                    {overdue && (
                      <span
                        className="os-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full well"
                        style={{
                          color: 'var(--os-ink)',
                          borderColor: 'var(--os-border-strong)',
                        }}
                      >
                        overdue
                      </span>
                    )}
                    <span
                      className="hidden sm:inline text-[11px] max-w-[84px] truncate"
                      title={t.projectTitle || t.listName}
                      style={{ color: 'var(--os-ink-dim)' }}
                    >
                      {t.projectTitle || t.listName}
                    </span>
                    {!done && (
                      <button
                        type="button"
                        onClick={() => void toggleTop3Pin(t)}
                        title="Promote to Daily Top 3"
                        className={`os-snap p-1 rounded-md hover:bg-white/[0.06] cursor-pointer ${
                          top3.length < 3 ? 'opacity-80 group-hover:opacity-100' : 'opacity-35 group-hover:opacity-100'
                        }`}
                        style={{ color: top3.length < 3 ? 'var(--os-ink-secondary)' : 'var(--os-ink-muted)' }}
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!done && (
                      <button
                        type="button"
                        onClick={() =>
                          startFocus({
                            taskId: t.id,
                            projectId: t.projectId,
                            label: t.title,
                            pomodoroMins,
                          })
                        }
                        title="Focus on task"
                        className="os-snap p-1 rounded-md opacity-50 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
                        style={{ color: 'var(--os-ink-secondary)' }}
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedTaskId(expanded ? null : t.id);
                        setNotesDraft((d) => ({ ...d, [t.id]: d[t.id] ?? t.notesMd }));
                      }}
                      title="Expand notes"
                      className="os-snap p-1 rounded-md opacity-45 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
                      style={{ color: 'var(--os-ink-muted)' }}
                    >
                      {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {triageTaskId === t.id && !done && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 mx-3.5 mb-2.5 well text-[11.5px]"
                    style={{ borderColor: 'var(--os-border-strong)' }}
                  >
                    <span className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-muted)' }}>
                      Rolled {t.rolloverCount}× — break friction?
                    </span>
                    <div className="flex items-center gap-1.5">
                      {onShrinkTaskWithCoach && (
                        <button
                          type="button"
                          onClick={() => {
                            setTriageTaskId(null);
                            onShrinkTaskWithCoach(t);
                          }}
                          className="os-snap chrome-btn px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Shrink</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setTriageTaskId(null);
                          void onUpdateTask(t.id, { scheduledDate: null, isTop3: false });
                        }}
                        className="os-snap px-2 py-1 well well-interactive cursor-pointer os-mono text-[10.5px]"
                        style={{ color: 'var(--os-ink-secondary)' }}
                      >
                        Backlog
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTriageTaskId(null);
                          void onUpdateTask(t.id, { status: 'dropped', isTop3: false });
                        }}
                        className="os-snap px-2 py-1 well well-interactive cursor-pointer os-mono text-[10.5px]"
                        style={{ color: 'var(--os-ink-muted)' }}
                      >
                        Drop
                      </button>
                    </div>
                  </div>
                )}

                {expanded && (
                  <div className="px-3.5 pb-3.5">
                    <textarea
                      rows={3}
                      value={notesDraft[t.id] ?? t.notesMd}
                      onChange={(e) =>
                        setNotesDraft((d) => ({ ...d, [t.id]: e.target.value }))
                      }
                      onBlur={() => {
                        const next = notesDraft[t.id];
                        if (next !== undefined && next !== t.notesMd) {
                          void onUpdateTask(t.id, { notesMd: next });
                        }
                      }}
                      placeholder="Markdown task notes..."
                      className="w-full p-2.5 text-xs os-mono well well-interactive bg-transparent focus:outline-none resize-none"
                      style={{ color: 'var(--os-ink)' }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ObsidianTile>
    </div>
  );
}
