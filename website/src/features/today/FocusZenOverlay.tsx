import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, Minimize2, Pause, Play, Square } from 'lucide-react';
import { useFocusTimer } from '@/app/FocusTimerProvider';

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function FocusZenOverlay() {
  const {
    state,
    elapsedSec,
    displaySec,
    isLogging,
    zenOpen,
    setZenOpen,
    togglePause,
    setMode,
    completeAndLog,
    discard,
  } = useFocusTimer();

  useEffect(() => {
    if (!zenOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setZenOpen(false);
      } else if (e.code === 'Space' && e.target === document.body) {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenOpen, setZenOpen, togglePause]);

  if (!zenOpen || !state.active || typeof document === 'undefined') return null;

  const r = 112;
  const circ = 2 * Math.PI * r;
  const progress =
    state.mode === 'pomodoro' && state.targetSec > 0
      ? Math.min(1, elapsedSec / state.targetSec)
      : Math.min(1, (elapsedSec % 3600) / 3600);
  const offset = circ * (1 - progress);
  const pomodoroComplete = state.mode === 'pomodoro' && displaySec === 0;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6"
      style={{
        background: 'radial-gradient(circle at 50% 35%, rgba(28, 28, 34, 0.96), #050507 78%)',
        backdropFilter: 'blur(12px)',
      }}
    >
      {/* Top Exit Bar */}
      <div className="absolute top-5 inset-x-6 max-w-2xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span
            className={`w-2 h-2 rounded-full ${state.running ? 'animate-pulse' : ''}`}
            style={{
              background: 'var(--os-signal)',
              boxShadow: state.running ? '0 0 12px rgba(255,255,255,0.55)' : 'none',
            }}
          />
          <span className="os-mono text-[11px] uppercase tracking-[0.12em]" style={{ color: 'var(--os-ink-muted)' }}>
            Focus Sanctuary · {state.mode === 'pomodoro' ? 'Pomodoro' : 'Stopwatch'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode(state.mode === 'pomodoro' ? 'stopwatch' : 'pomodoro')}
            className="os-snap os-mono text-[11px] px-2.5 py-1.5 well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            {state.mode === 'pomodoro' ? 'Switch to Watch' : 'Switch to Pomo'}
          </button>
          <button
            type="button"
            onClick={() => setZenOpen(false)}
            className="os-snap os-mono text-[11px] px-3 py-1.5 well well-interactive cursor-pointer inline-flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-secondary)' }}
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Central Precision Radial Gauge */}
      <div className="flex flex-col items-center gap-7 max-w-md w-full text-center">
        <div className="space-y-1.5">
          <p className="os-mono text-[11px] uppercase tracking-[0.1em]" style={{ color: 'var(--os-ink-dim)' }}>
            {pomodoroComplete ? 'Block Complete' : state.running ? 'In Flow' : 'Paused'}
          </p>
          <h2 className="os-display text-xl sm:text-2xl leading-snug" style={{ color: 'var(--os-ink)' }}>
            {state.label}
          </h2>
        </div>

        <div className="relative w-64 h-64 flex items-center justify-center">
          <svg viewBox="0 0 256 256" className="w-full h-full">
            <circle
              cx="128"
              cy="128"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="4"
            />
            <circle
              cx="128"
              cy="128"
              r={r}
              fill="none"
              stroke="#F2F2F5"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              transform="rotate(-90 128 128)"
              style={{
                transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                filter: 'drop-shadow(0 0 10px rgba(255,255,255,0.3))',
              }}
            />
          </svg>
          <div className="absolute flex flex-col items-center gap-1">
            <span
              className="os-display os-mono text-5xl tracking-tight tabular-nums"
              style={{ color: 'var(--os-ink)' }}
            >
              {fmtClock(displaySec)}
            </span>
            <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
              {Math.floor(elapsedSec / 60)}m elapsed
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!pomodoroComplete && (
            <button
              type="button"
              onClick={togglePause}
              className="os-snap chrome-btn px-5 py-2.5 rounded-[11px] text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
            >
              {state.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{state.running ? 'Pause' : 'Resume'}</span>
            </button>
          )}

          {state.taskId ? (
            <button
              type="button"
              disabled={isLogging}
              onClick={() => void completeAndLog({ markTaskDone: true })}
              className={`os-snap px-4 py-2.5 rounded-[11px] text-xs font-semibold cursor-pointer inline-flex items-center gap-2 ${
                pomodoroComplete ? 'chrome-btn' : 'well well-interactive'
              }`}
              style={pomodoroComplete ? undefined : { color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isLogging ? 'Saving...' : 'Log & Mark Done'}</span>
            </button>
          ) : null}

          <button
            type="button"
            disabled={isLogging}
            onClick={() => void completeAndLog()}
            className={`os-snap px-4 py-2.5 rounded-[11px] text-xs font-medium cursor-pointer ${
              pomodoroComplete && !state.taskId ? 'chrome-btn font-semibold' : 'well well-interactive'
            }`}
            style={pomodoroComplete && !state.taskId ? undefined : { color: 'var(--os-ink-secondary)' }}
          >
            Log Session
          </button>

          <button
            type="button"
            onClick={discard}
            title="Discard session"
            className="os-snap p-2.5 well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink-dim)' }}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
          Esc to return to Today
        </p>
      </div>
    </div>,
    document.body,
  );
}
