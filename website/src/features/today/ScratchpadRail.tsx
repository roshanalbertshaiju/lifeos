import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react';
import type { DayPeriod } from '@daily-os/shared/domain';
import type { DailyLogDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface ScratchpadRailProps {
  date: string;
  dayPeriod?: DayPeriod;
  dailyLog: DailyLogDto;
  onSaveDailyLog: (patch: Record<string, unknown>) => Promise<void>;
  onPromoteToTask: (text: string) => Promise<void>;
  onPromoteToVault: (title: string, body: string) => Promise<void>;
}

export function ScratchpadRail({
  date,
  dayPeriod = 'evening',
  dailyLog,
  onSaveDailyLog,
  onPromoteToTask,
  onPromoteToVault,
}: ScratchpadRailProps) {
  const [text, setText] = useState(dailyLog.scratchpadMd);
  const [win, setWin] = useState(dailyLog.reflectionWin);
  const [blocker, setBlocker] = useState(dailyLog.reflectionBlocker);
  const [nextMove, setNextMove] = useState(dailyLog.reflectionNext);
  const [saveState, setSaveState] = useState<'Saved' | 'Saving...' | 'Save failed'>('Saved');
  const [toast, setToast] = useState<string | null>(null);
  const hasReflection = Boolean(
    dailyLog.reflectionWin.trim() ||
      dailyLog.reflectionBlocker.trim() ||
      dailyLog.reflectionNext.trim(),
  );
  const [reflectionOpen, setReflectionOpen] = useState(dayPeriod === 'evening' || hasReflection);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const debounceRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Record<string, unknown>>({});
  const onSaveRef = useRef(onSaveDailyLog);
  onSaveRef.current = onSaveDailyLog;

  useEffect(() => {
    setText(dailyLog.scratchpadMd);
    setWin(dailyLog.reflectionWin);
    setBlocker(dailyLog.reflectionBlocker);
    setNextMove(dailyLog.reflectionNext);
    setSaveState('Saved');
  }, [date, dailyLog.scratchpadMd, dailyLog.reflectionWin, dailyLog.reflectionBlocker, dailyLog.reflectionNext]);

  useEffect(() => {
    if (dayPeriod === 'evening') {
      setReflectionOpen(true);
    }
  }, [dayPeriod]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const pending = pendingPatchRef.current;
      if (Object.keys(pending).length > 0) {
        pendingPatchRef.current = {};
        void onSaveRef.current(pending).catch(() => undefined);
      }
    };
  }, []);

  const scheduleSave = (patch: Record<string, unknown>) => {
    pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    setSaveState('Saving...');
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      const merged = pendingPatchRef.current;
      pendingPatchRef.current = {};
      if (Object.keys(merged).length === 0) return;
      void onSaveRef
        .current(merged)
        .then(() => setSaveState('Saved'))
        .catch(() => setSaveState('Save failed'));
    }, 450);
  };

  const getActiveBlock = (): string => {
    const el = textareaRef.current;
    if (!el) return text.trim();
    const selected = text.slice(el.selectionStart, el.selectionEnd).trim();
    if (selected) return selected;

    // Fallback to the current line at cursor
    const before = text.slice(0, el.selectionStart);
    const lineStart = before.lastIndexOf('\n') + 1;
    const after = text.indexOf('\n', el.selectionStart);
    const lineEnd = after === -1 ? text.length : after;
    const line = text.slice(lineStart, lineEnd).replace(/^[-*]\s+(\[[ xX]\]\s+)?/, '').trim();
    return line || text.trim();
  };

  const flashToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2200);
  };

  const handlePromoteTask = async () => {
    const block = getActiveBlock();
    if (!block) return;
    const firstLine = block.split('\n')[0]?.trim() || block;
    try {
      await onPromoteToTask(firstLine.slice(0, 220));
      flashToast('Promoted to Today Task');
    } catch {
      flashToast('Could not promote task');
    }
  };

  const handlePromoteVault = async () => {
    const block = getActiveBlock();
    if (!block) return;
    const lines = block.split('\n');
    const title = (lines[0] || `Note · ${date}`).replace(/^#+\s*/, '').slice(0, 120);
    const body = lines.length > 1 ? lines.slice(1).join('\n').trim() : block;
    try {
      await onPromoteToVault(title, body);
      flashToast('Saved to Idea Vault');
    } catch {
      flashToast('Could not save note');
    }
  };

  return (
    <ObsidianTile variant="quiet" className="p-5 flex flex-col justify-between gap-4 h-full">
      <div className="space-y-3 flex-1 flex flex-col">
        <div className="flex items-center justify-between">
          <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink-secondary)' }}>
            Daily Scratchpad
          </h2>
          <span
            className="os-mono text-[11px]"
            style={{ color: toast ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}
          >
            {toast || saveState}
          </span>
        </div>

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            scheduleSave({ scratchpadMd: e.target.value });
          }}
          rows={12}
          placeholder="Capture thoughts, meeting fragments, or ideas... Select a line and promote it in 1 click."
          className="w-full flex-1 min-h-[240px] resize-none p-3.5 text-[13px] leading-relaxed focus:outline-none os-mono well well-interactive placeholder:text-[var(--os-ink-dim)]"
          style={{ color: 'var(--os-ink)' }}
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void handlePromoteTask()}
            className="os-snap px-3 py-1.5 well well-interactive cursor-pointer flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Promote to Task</span>
          </button>
          <button
            type="button"
            onClick={() => void handlePromoteVault()}
            className="os-snap px-3 py-1.5 well well-interactive cursor-pointer flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Save to Vault</span>
          </button>
        </div>
      </div>

      {/* Collapsible Micro-Reflection Footer */}
      <div className="pt-4 space-y-2.5 text-xs" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
        <button
          type="button"
          onClick={() => setReflectionOpen((v) => !v)}
          className="w-full flex items-center justify-between os-mono text-[11px] uppercase tracking-[0.09em] cursor-pointer"
          style={{ color: 'var(--os-ink-dim)' }}
        >
          <span>Micro-Reflection</span>
          {reflectionOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>

        {reflectionOpen && (
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 px-3 py-2 well well-interactive cursor-text">
              <span
                className="os-mono text-[11px] w-11 shrink-0 font-medium"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                Win
              </span>
              <input
                value={win}
                onChange={(e) => {
                  setWin(e.target.value);
                  scheduleSave({ reflectionWin: e.target.value });
                }}
                placeholder="Key win today..."
                className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
            <label className="flex items-center gap-2.5 px-3 py-2 well well-interactive cursor-text">
              <span
                className="os-mono text-[11px] w-11 shrink-0"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Block
              </span>
              <input
                value={blocker}
                onChange={(e) => {
                  setBlocker(e.target.value);
                  scheduleSave({ reflectionBlocker: e.target.value });
                }}
                placeholder="What slowed you down..."
                className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
            <label className="flex items-center gap-2.5 px-3 py-2 well well-interactive cursor-text">
              <span
                className="os-mono text-[11px] w-11 shrink-0"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                Next
              </span>
              <input
                value={nextMove}
                onChange={(e) => {
                  setNextMove(e.target.value);
                  scheduleSave({ reflectionNext: e.target.value });
                }}
                placeholder="First move tomorrow..."
                className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
          </div>
        )}
      </div>
    </ObsidianTile>
  );
}
