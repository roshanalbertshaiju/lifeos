import { Square } from 'lucide-react';
import { useFocusTimer } from '@/app/FocusTimerProvider';

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GlobalFocusPill({ visible }: { visible: boolean }) {
  const { state, displaySec, togglePause, completeAndLog, discard, isLogging } = useFocusTimer();

  if (!visible || !state.active) return null;

  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 md:right-6 z-40">
      <div className="obsidian-tile live-shine-edge px-3.5 py-2 flex items-center gap-2.5 text-xs">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${state.running ? 'animate-pulse' : ''}`}
          style={{ background: 'var(--os-shine)', boxShadow: '0 0 10px var(--os-shine)' }}
        />
        <span className="max-w-[140px] truncate font-medium">{state.label}</span>
        <span className="os-mono font-semibold text-sm">{fmtClock(displaySec)}</span>
        <button
          type="button"
          onClick={togglePause}
          className="os-snap chrome-btn px-2 py-0.5 rounded font-semibold cursor-pointer"
        >
          {state.running ? 'Pause' : 'Resume'}
        </button>
        <button
          type="button"
          disabled={isLogging}
          onClick={() => void completeAndLog()}
          className="os-snap px-2 py-0.5 well cursor-pointer"
          style={{ color: 'var(--os-shine-bright)', borderColor: 'var(--os-shine-rim)' }}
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
      </div>
    </div>
  );
}
