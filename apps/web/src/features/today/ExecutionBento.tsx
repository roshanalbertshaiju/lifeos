import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Play, Plus, Star, Square } from 'lucide-react';
import { parseQuickTaskInput } from '@daily-os/shared';
import type { TaskDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useFocusTimer } from '@/app/FocusTimerProvider';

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
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ExecutionBento({
  date,
  top3,
  todayTasks,
  todayFocusMins,
  pomodoroMins,
  onCreateTask,
  onUpdateTask,
}: ExecutionBentoProps) {
  const [quickTask, setQuickTask] = useState('');
  const [quickTop3, setQuickTop3] = useState('');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { state: focus, displaySec, startFocus, togglePause, setMode, completeAndLog, discard, isLogging } =
    useFocusTimer();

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
    <div className="space-y-3">
      {/* Daily Top 3 Hero Bento */}
      <ObsidianTile className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-4 rounded-full chrome-btn inline-block" />
            <h2 className="os-display text-sm">Daily Top 3</h2>
          </div>
          <div className="flex items-center gap-2 text-xs os-mono">
            <span style={{ color: 'var(--os-ink-dim)' }}>{todayFocusMins}m focused</span>
            <span style={{ color: 'var(--os-ink-muted)' }}>{top3Done}/3</span>
          </div>
        </div>

        {errorMsg && (
          <div
            className="text-xs px-2.5 py-1.5 well"
            style={{ borderColor: 'var(--os-shine-rim)', color: 'var(--os-shine-bright)' }}
          >
            {errorMsg}
          </div>
        )}

        <div className="space-y-2">
          {top3.map((t) => {
            const done = t.status === 'done';
            return (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2 p-2.5 text-xs transition-all"
                style={{
                  background: done ? 'var(--os-done-bg)' : 'var(--os-inset-bg)',
                  border: `1px solid ${done ? 'var(--os-done-border)' : 'var(--os-border)'}`,
                  borderRadius: 'var(--os-radius-sm)',
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleComplete(t)}
                  className="os-snap flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                      done ? 'chrome-btn font-bold' : ''
                    }`}
                    style={done ? undefined : { border: '1.5px solid var(--os-border-strong)' }}
                  >
                    {done && <Check className="w-3 h-3" strokeWidth={2.6} />}
                  </span>
                  <span className={`truncate ${done ? 'line-through opacity-50' : 'font-medium'}`}>
                    {t.title}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {t.rolloverCount >= 2 && (
                    <span
                      className="os-mono px-1.5 py-0.5 rounded"
                      title={`Rolled over ${t.rolloverCount} times`}
                      style={{
                        border: '1px solid var(--os-shine-rim)',
                        color: 'var(--os-shine-bright)',
                        background: 'var(--os-shine-soft)',
                      }}
                    >
                      ×{t.rolloverCount}
                    </span>
                  )}
                  <span className="hidden sm:inline" style={{ color: 'var(--os-ink-dim)' }}>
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
                      className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                      style={{ color: 'var(--os-ink-muted)' }}
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleTop3Pin(t)}
                    title="Unpin from Top 3"
                    className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                    style={{ color: 'var(--os-ink-dim)' }}
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>
              </div>
            );
          })}

          {top3.length < 3 && (
            <form onSubmit={handleAddTop3} className="flex items-center gap-2 px-2.5 py-2 well">
              <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
              <input
                value={quickTop3}
                onChange={(e) => setQuickTop3(e.target.value)}
                placeholder={`Pin priority #${top3.length + 1} for today...`}
                className="w-full bg-transparent text-xs focus:outline-none"
                style={{ color: 'var(--os-ink)' }}
              />
            </form>
          )}
        </div>

        {/* Embedded Active Focus Timer Widget */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs ${
            focus.active ? 'live-shine-edge' : 'well'
          }`}
          style={{
            background: 'var(--os-inset-bg)',
            borderRadius: 'var(--os-radius-sm)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${focus.running ? 'animate-pulse' : ''}`}
              style={{
                background: focus.active ? 'var(--os-shine)' : 'var(--os-ink-dim)',
                boxShadow: focus.active ? '0 0 10px var(--os-shine)' : 'none',
              }}
            />
            <span className="truncate font-medium">
              {focus.active ? `Focus · ${focus.label}` : 'Focus Timer Ready'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMode(focus.mode === 'pomodoro' ? 'stopwatch' : 'pomodoro')}
              className="os-mono px-1.5 py-0.5 rounded well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
              title="Toggle Pomodoro / Stopwatch"
            >
              {focus.mode === 'pomodoro' ? 'Pomo' : 'Watch'}
            </button>
            <span className="os-mono font-semibold text-sm min-w-[44px] text-right">
              {fmtClock(focus.active ? displaySec : pomodoroMins * 60)}
            </span>
            {!focus.active ? (
              <button
                type="button"
                onClick={() => startFocus({ label: top3.find((t) => t.status === 'todo')?.title ?? 'Deep Work', pomodoroMins })}
                className="os-snap chrome-btn px-2.5 py-0.5 rounded font-semibold cursor-pointer"
              >
                Start
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={togglePause}
                  className="os-snap chrome-btn px-2.5 py-0.5 rounded font-semibold cursor-pointer"
                >
                  {focus.running ? 'Pause' : 'Resume'}
                </button>
                <button
                  type="button"
                  disabled={isLogging}
                  onClick={() => void completeAndLog()}
                  className="os-snap px-2 py-0.5 well cursor-pointer"
                  style={{ color: 'var(--os-shine-bright)', borderColor: 'var(--os-shine-rim)' }}
                  title="Finish and log minutes to Focus Sessions"
                >
                  Log
                </button>
                <button
                  type="button"
                  onClick={discard}
                  className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                  style={{ color: 'var(--os-ink-dim)' }}
                  title="Discard timer"
                >
                  <Square className="w-3 h-3" />
                </button>
              </>
            )}
          </div>
        </div>
      </ObsidianTile>

      {/* Today's Scheduled Tasks Bento */}
      <ObsidianTile className="p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="os-display text-sm">Today's Tasks</h2>
          <span className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
            {todayTasks.filter((t) => t.status === 'done').length}/{todayTasks.length}
          </span>
        </div>

        <form onSubmit={handleAddTask} className="flex items-center gap-2 px-2.5 py-2 well">
          <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
          <input
            value={quickTask}
            onChange={(e) => setQuickTask(e.target.value)}
            placeholder="Quick add task (try #work @tomorrow !top3)..."
            className="w-full bg-transparent text-xs focus:outline-none"
            style={{ color: 'var(--os-ink)' }}
          />
        </form>

        <div className="space-y-1.5">
          {todayTasks.length === 0 && (
            <p className="text-xs py-2 text-center" style={{ color: 'var(--os-ink-dim)' }}>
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
                className="rounded-lg transition-colors"
                style={{
                  background: done ? 'transparent' : 'var(--os-inset-bg)',
                  border: `1px solid ${done ? 'transparent' : 'var(--os-border)'}`,
                }}
              >
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleComplete(t)}
                    className="os-snap flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                        done ? 'chrome-btn font-bold' : ''
                      }`}
                      style={done ? undefined : { border: '1.5px solid var(--os-border-strong)' }}
                    >
                      {done && <Check className="w-3 h-3" strokeWidth={2.6} />}
                    </span>
                    <span className={`truncate ${done ? 'line-through opacity-45' : ''}`}>
                      {t.title}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {overdue && (
                      <span
                        className="os-mono px-1.5 py-0.5 rounded"
                        style={{ color: 'var(--os-shine-bright)', background: 'var(--os-shine-soft)' }}
                      >
                        overdue
                      </span>
                    )}
                    <span className="hidden sm:inline" style={{ color: 'var(--os-ink-dim)' }}>
                      {t.projectTitle || t.listName}
                    </span>
                    {!done && (
                      <button
                        type="button"
                        onClick={() => void toggleTop3Pin(t)}
                        title="Promote to Daily Top 3"
                        className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                        style={{ color: 'var(--os-ink-dim)' }}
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
                        className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                        style={{ color: 'var(--os-ink-muted)' }}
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
                      className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                      style={{ color: 'var(--os-ink-dim)' }}
                    >
                      {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-2.5 pb-2.5">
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
                      className="w-full p-2 text-xs os-mono well bg-transparent focus:outline-none resize-none"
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
