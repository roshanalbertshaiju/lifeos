import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckSquare,
  FileText,
  Moon,
  Play,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import { parseQuickTaskInput } from '@daily-os/shared';
import { api } from '@/lib/api';
import { useTheme } from '@/app/ThemeProvider';
import { useFocusTimer } from '@/app/FocusTimerProvider';
import type { NavTab } from '@/components/AppShell';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  currentDate: string;
  onNavigate: (tab: NavTab) => void;
  onOpenShutdown: () => void;
}

export function CommandPalette({
  open,
  onClose,
  currentDate,
  onNavigate,
  onOpenShutdown,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const { startFocus } = useFocusTimer();

  useEffect(() => {
    if (open) {
      setQuery('');
      setStatusMsg(null);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const trimmed = query.trim();

  const slashMode = useMemo(() => {
    if (trimmed.startsWith('/task')) return 'task';
    if (trimmed.startsWith('/note')) return 'note';
    if (trimmed.startsWith('/focus')) return 'focus';
    return null;
  }, [trimmed]);

  if (!open) return null;

  const runTaskCapture = async (rawText: string, forceTop3 = false) => {
    const clean = rawText.replace(/^\/task\s*/i, '').trim();
    if (!clean) return;
    setBusy(true);
    try {
      const parsed = parseQuickTaskInput(clean, currentDate);
      await api.createTask({
        title: parsed.title,
        listName: parsed.listName,
        scheduledDate: parsed.scheduledDate ?? currentDate,
        isTop3: forceTop3 || parsed.isTop3,
      });
      await queryClient.invalidateQueries({ queryKey: ['today'] });
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setBusy(false);
    }
  };

  const runNoteCapture = async (rawText: string) => {
    const clean = rawText.replace(/^\/note\s*/i, '').trim();
    if (!clean) return;
    setBusy(true);
    try {
      const [titlePart, ...bodyParts] = clean.split('|');
      await api.createVaultNote({
        title: (titlePart ?? clean).trim(),
        contentMd: bodyParts.join('|').trim(),
        tags: ['quick-capture'],
      });
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save note');
    } finally {
      setBusy(false);
    }
  };

  const runFocusLaunch = (rawText: string) => {
    const label = rawText.replace(/^\/focus\s*/i, '').trim() || 'Deep Work';
    startFocus({ label });
    onNavigate('today');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed || busy) return;
    if (slashMode === 'task') return runTaskCapture(trimmed);
    if (slashMode === 'note') return runNoteCapture(trimmed);
    if (slashMode === 'focus') return runFocusLaunch(trimmed);
    return runTaskCapture(trimmed);
  };

  const navActions: Array<{ label: string; hint: string; run: () => void }> = [
    { label: 'Go to Today', hint: 'Dashboard', run: () => { onNavigate('today'); onClose(); } },
    { label: 'Go to Tasks & Projects', hint: 'Works to Do', run: () => { onNavigate('tasks'); onClose(); } },
    { label: 'Go to Workout Tracker', hint: 'Gym Logger', run: () => { onNavigate('workout'); onClose(); } },
    { label: 'Go to Library & Vault', hint: 'Knowledge', run: () => { onNavigate('library'); onClose(); } },
    { label: 'Go to Insights & Review', hint: 'Analytics', run: () => { onNavigate('insights'); onClose(); } },
    { label: 'Start 60-Second Shutdown Ritual', hint: 'End of day', run: () => { onClose(); onOpenShutdown(); } },
    { label: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`, hint: 'Theme', run: () => { toggleTheme(); onClose(); } },
  ];

  const filteredNav = !slashMode
    ? navActions.filter((a) => !trimmed || a.label.toLowerCase().includes(trimmed.toLowerCase()))
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ background: 'rgba(0,0,0,0.74)', backdropFilter: 'blur(10px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="obsidian-tile live-shine-edge w-full max-w-xl p-4 space-y-3">
        <form onSubmit={handleSubmit} className="flex items-center gap-2.5 pb-3" style={{ borderBottom: '1px solid var(--os-border)' }}>
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-muted)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump, or type /task, /note, /focus (supports #work @tomorrow !top3)..."
            className="w-full bg-transparent text-sm focus:outline-none"
            style={{ color: 'var(--os-ink)' }}
          />
          <span className="os-mono text-xs px-1.5 py-0.5 well" style={{ color: 'var(--os-ink-muted)' }}>
            Esc
          </span>
        </form>

        {statusMsg && (
          <div className="text-xs px-3 py-2 well" style={{ borderColor: 'var(--os-shine-rim)', color: 'var(--os-shine-bright)' }}>
            {statusMsg}
          </div>
        )}

        {/* Quick Slash Shortcuts */}
        {!trimmed && (
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setQuery('/task ')}
              className="os-snap p-2.5 well text-left cursor-pointer space-y-1"
            >
              <div className="flex items-center gap-1.5 font-medium">
                <CheckSquare className="w-3.5 h-3.5" style={{ color: 'var(--os-shine-bright)' }} />
                <span className="os-mono">/task</span>
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Capture task fast</div>
            </button>
            <button
              type="button"
              onClick={() => setQuery('/note ')}
              className="os-snap p-2.5 well text-left cursor-pointer space-y-1"
            >
              <div className="flex items-center gap-1.5 font-medium">
                <FileText className="w-3.5 h-3.5" style={{ color: 'var(--os-shine-bright)' }} />
                <span className="os-mono">/note</span>
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Save to Idea Vault</div>
            </button>
            <button
              type="button"
              onClick={() => setQuery('/focus ')}
              className="os-snap p-2.5 well text-left cursor-pointer space-y-1"
            >
              <div className="flex items-center gap-1.5 font-medium">
                <Play className="w-3.5 h-3.5" style={{ color: 'var(--os-shine-bright)' }} />
                <span className="os-mono">/focus</span>
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Start focus timer</div>
            </button>
          </div>
        )}

        {/* Live Action Preview when typing */}
        {trimmed && (
          <div className="space-y-1.5 text-xs">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (slashMode === 'note') void runNoteCapture(trimmed);
                else if (slashMode === 'focus') runFocusLaunch(trimmed);
                else void runTaskCapture(trimmed);
              }}
              className="os-snap w-full flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer chrome-btn font-semibold"
            >
              <span className="truncate">
                {slashMode === 'note'
                  ? `Save Vault Note: "${trimmed.replace(/^\/note\s*/i, '') || '...'}"`
                  : slashMode === 'focus'
                    ? `Start Focus Timer: "${trimmed.replace(/^\/focus\s*/i, '') || 'Deep Work'}"`
                    : `Add Task: "${trimmed.replace(/^\/task\s*/i, '')}"`}
              </span>
              <span className="os-mono text-xs opacity-75 shrink-0 ml-2">Enter ↵</span>
            </button>

            {!slashMode && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runTaskCapture(trimmed, true)}
                  className="os-snap px-3 py-2 well text-left cursor-pointer flex items-center justify-between"
                >
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--os-shine-bright)' }} />
                    Pin as Daily Top 3
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" style={{ color: 'var(--os-ink-dim)' }} />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runNoteCapture(trimmed)}
                  className="os-snap px-3 py-2 well text-left cursor-pointer flex items-center justify-between"
                >
                  <span className="flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" style={{ color: 'var(--os-ink-muted)' }} />
                    Save to Idea Vault
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" style={{ color: 'var(--os-ink-dim)' }} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Navigation Commands */}
        {filteredNav.length > 0 && (
          <div className="space-y-1 max-h-56 overflow-y-auto pt-1">
            {filteredNav.map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={action.run}
                className="os-snap w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-left cursor-pointer hover:bg-white/5"
              >
                <span className="flex items-center gap-2">
                  {action.hint === 'Theme' ? (
                    theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5" style={{ color: 'var(--os-ink-dim)' }} />
                  )}
                  <span>{action.label}</span>
                </span>
                <span className="os-mono" style={{ color: 'var(--os-ink-dim)' }}>
                  {action.hint}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
