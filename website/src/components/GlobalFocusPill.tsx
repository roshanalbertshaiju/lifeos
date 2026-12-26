import { Maximize2, Square } from 'lucide-react';
import { useFocusTimer } from '@/app/FocusTimerProvider';

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GlobalFocusPill({ visible }: { visible: boolean }) {
  const { state, displaySec, zenOpen, setZenOpen, togglePause, completeAndLog, discard, isLogging } =
    useFocusTimer();

  if (!visible || !state.active || zenOpen) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40">
      <div className="obsidian-tile obsidian-tile-raised px-4 py-2.5 flex items-center gap-2.5 text-xs">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${state.running ? 'animate-pulse' : ''}`}
          style={{
            background: 'var(--os-signal)',
            boxShadow: state.running ? '0 0 10px rgba(255,255,255,0.45)' : 'none',
          }}
        />
        <span className="max-w-[140px] truncate font-medium text-[13px]" style={{ color: 'var(--os-ink)' }}>
          {state.label}
        </span>
        <span className="os-mono font-semibold text-sm" style={{ color: 'var(--os-ink)' }}>
          {fmtClock(displaySec)}
        </span>
        <button
          type="button"
          onClick={togglePause}
          className="os-snap chrome-btn px-2.5 py-1 rounded-md font-semibold cursor-pointer"
        >
          {state.running ? 'Pause' : 'Resume'}
        </button>
        <button
          type="button"
          disabled={isLogging}
          onClick={() => void completeAndLog()}
          className="os-snap px-2.5 py-1 well well-interactive cursor-pointer font-medium"
          style={{ color: 'var(--os-ink-secondary)' }}
        >
          Log
        </button>
        <button
          type="button"
          onClick={() => setZenOpen(true)}
          className="os-snap p-1 rounded-md hover:bg-white/5 cursor-pointer"
          style={{ color: 'var(--os-ink-muted)' }}
          title="Open Focus Zen Mode"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={discard}
          className="os-snap p-1 rounded-md hover:bg-white/5 cursor-pointer"
          style={{ color: 'var(--os-ink-dim)' }}
          title="Discard timer"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
