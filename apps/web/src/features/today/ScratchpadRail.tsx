import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react';
import type { DailyLogDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface ScratchpadRailProps {
  date: string;
  dailyLog: DailyLogDto;
  onSaveDailyLog: (patch: Record<string, unknown>) => Promise<void>;
  onPromoteToTask: (text: string) => Promise<void>;
  onPromoteToVault: (title: string, body: string) => Promise<void>;
}

export function ScratchpadRail({
  date,
  dailyLog,
  onSaveDailyLog,
  onPromoteToTask,
  onPromoteToVault,
}: ScratchpadRailProps) {
  const [text, setText] = useState(dailyLog.scratchpadMd);
  const [win, setWin] = useState(dailyLog.reflectionWin);
  const [blocker, setBlocker] = useState(dailyLog.reflectionBlocker);
  const [nextMove, setNextMove] = useState(dailyLog.reflectionNext);
  const [saveState, setSaveState] = useState<'Saved' | 'Saving...'>('Saved');
  const [toast, setToast] = useState<string | null>(null);
  const [reflectionOpen, setReflectionOpen] = useState(true);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setText(dailyLog.scratchpadMd);
    setWin(dailyLog.reflectionWin);
    setBlocker(dailyLog.reflectionBlocker);
    setNextMove(dailyLog.reflectionNext);
    setSaveState('Saved');
  }, [date, dailyLog.scratchpadMd, dailyLog.reflectionWin, dailyLog.reflectionBlocker, dailyLog.reflectionNext]);

  const scheduleSave = (patch: Record<string, unknown>) => {
    setSaveState('Saving...');
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void onSaveDailyLog(patch).then(() => setSaveState('Saved'));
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
    window.setTimeout(() => setToast(null), 2200);
  };

  const handlePromoteTask = async () => {
    const block = getActiveBlock();
    if (!block) return;
    const firstLine = block.split('\n')[0]?.trim() || block;
    await onPromoteToTask(firstLine.slice(0, 220));
    flashToast('Promoted to Today Task');
  };

  const handlePromoteVault = async () => {
    const block = getActiveBlock();
    if (!block) return;
    const lines = block.split('\n');
    const title = (lines[0] || `Note · ${date}`).replace(/^#+\s*/, '').slice(0, 120);
    const body = lines.length > 1 ? lines.slice(1).join('\n').trim() : block;
    await onPromoteToVault(title, body);
    flashToast('Saved to Idea Vault');
  };

  return (
    <ObsidianTile className="p-4 flex flex-col justify-between gap-3 h-full">
      <div className="space-y-2.5 flex-1 flex flex-col">
        <div className="flex items-center justify-between">
          <h2 className="os-display text-sm">Daily Scratchpad</h2>
          <span className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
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
          placeholder="Dump thoughts, meeting fragments, ideas... Select a line and promote it in 1 click."
          className="w-full flex-1 min-h-[220px] resize-none p-3 text-xs leading-relaxed focus:outline-none os-mono well"
          style={{ color: 'var(--os-ink)' }}
        />

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => void handlePromoteTask()}
            className="os-snap px-2.5 py-1.5 well cursor-pointer flex items-center gap-1"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Promote to Task</span>
          </button>
          <button
            type="button"
            onClick={() => void handlePromoteVault()}
            className="os-snap px-2.5 py-1.5 well cursor-pointer flex items-center gap-1"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Save to Vault</span>
          </button>
        </div>
      </div>

      {/* Collapsible Micro-Reflection Footer */}
      <div className="pt-3 space-y-2 text-xs" style={{ borderTop: '1px solid var(--os-border)' }}>
        <button
          type="button"
          onClick={() => setReflectionOpen((v) => !v)}
          className="w-full flex items-center justify-between os-mono uppercase tracking-wider cursor-pointer"
          style={{ color: 'var(--os-ink-dim)' }}
        >
          <span>Micro-Reflection</span>
          {reflectionOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>

        {reflectionOpen && (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 px-2.5 py-1.5 well">
              <span className="os-mono shrink-0 font-semibold" style={{ color: 'var(--os-ink)' }}>
                Win
              </span>
              <input
                value={win}
                onChange={(e) => {
                  setWin(e.target.value);
                  scheduleSave({ reflectionWin: e.target.value });
                }}
                placeholder="Key win today..."
                className="w-full bg-transparent focus:outline-none"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
            <label className="flex items-center gap-2 px-2.5 py-1.5 well">
              <span className="os-mono shrink-0" style={{ color: 'var(--os-ink-muted)' }}>
                Block
              </span>
              <input
                value={blocker}
                onChange={(e) => {
                  setBlocker(e.target.value);
                  scheduleSave({ reflectionBlocker: e.target.value });
                }}
                placeholder="What slowed you down..."
                className="w-full bg-transparent focus:outline-none"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
            <label className="flex items-center gap-2 px-2.5 py-1.5 well">
              <span className="os-mono shrink-0" style={{ color: 'var(--os-shine-bright)' }}>
                Next
              </span>
              <input
                value={nextMove}
                onChange={(e) => {
                  setNextMove(e.target.value);
                  scheduleSave({ reflectionNext: e.target.value });
                }}
                placeholder="First move tomorrow..."
                className="w-full bg-transparent focus:outline-none"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
          </div>
        )}
      </div>
    </ObsidianTile>
  );
}
