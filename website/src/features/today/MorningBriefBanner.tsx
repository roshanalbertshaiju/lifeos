import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  AudioLines,
  CalendarCheck2,
  ChevronRight,
  Flame,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import type { DailySignal, MorningBriefPayload } from '@daily-os/shared';
import type { DayPeriod, DayTier } from '@daily-os/shared/domain';

interface MorningBriefBannerProps {
  date: string;
  yesterdayDate: string;
  dayPeriod: DayPeriod;
  todayTier: DayTier;
  yesterdayNext: string;
  missedYesterday: boolean;
  yesterdayShutdownDone: boolean;
  canPinTop3: boolean;
  top3AlreadyHasNext: boolean;
  top3Titles?: string[];
  top3Ids?: string[];
  signals?: DailySignal[];
  morningBrief?: MorningBriefPayload | null;
  briefLoading?: boolean;
  onRefreshBrief?: () => void;
  onPinAsTop3: (title: string, existingTaskId?: string | null) => Promise<void>;
  onStartFocus: (label: string, openZen?: boolean) => void;
  onReviewYesterday: (yesterdayDate: string) => void;
  onOpenCoachPrompt?: (prompt: string) => void;
  onStartVoiceRitual?: (mode: 'morning_brief' | 'evening_shutdown' | 'weekly_reset') => void;
  onOpenWeeklyReset?: () => void;
  onTriageStuckTask?: (taskId: string, action: 'backlog' | 'drop') => Promise<void>;
}

function readDismissedIds(date: string): Set<string> {
  const out = new Set<string>();
  try {
    const raw = localStorage.getItem(`daily-os-signals-dismissed-${date}`);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === 'string') out.add(item);
        }
      }
    }
  } catch {
    // ignore storage quota errors
  }
  return out;
}

function saveDismissedIds(date: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`daily-os-signals-dismissed-${date}`, JSON.stringify([...ids]));
  } catch {
    // ignore storage quota errors
  }
}

export function MorningBriefBanner({
  date,
  yesterdayDate,
  dayPeriod,
  todayTier,
  yesterdayNext,
  missedYesterday,
  yesterdayShutdownDone,
  canPinTop3,
  top3AlreadyHasNext,
  top3Titles = [],
  top3Ids = [],
  signals: serverSignals,
  morningBrief,
  briefLoading = false,
  onRefreshBrief,
  onPinAsTop3,
  onStartFocus,
  onReviewYesterday,
  onOpenCoachPrompt,
  onStartVoiceRitual,
  onOpenWeeklyReset,
  onTriageStuckTask,
}: MorningBriefBannerProps) {
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => readDismissedIds(date));
  const [activeIndex, setActiveIndex] = useState(0);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    setDismissedIds(readDismissedIds(date));
    setActiveIndex(0);
  }, [date]);

  // Merge server signals with live morning brief if fetched lazily after initial Today load
  const effectiveSignals = useMemo<DailySignal[]>(() => {
    const list: DailySignal[] = [...(serverSignals ?? [])];
    const existingTop3TitleSet = new Set(top3Titles.map((t) => t.trim().toLowerCase()));
    const existingTop3IdSet = new Set(top3Ids);

    // If morningBrief arrived via lazy query and isn't already in serverSignals, inject at priority 20
    if (
      morningBrief &&
      (dayPeriod !== 'evening' || canPinTop3) &&
      !list.some((s) => s.kind === 'morning_brief')
    ) {
      const filtered = list.filter((s) => s.kind !== 'first_move');
      filtered.push({
        id: `morning_brief:${date}`,
        kind: 'morning_brief',
        priority: 20,
        label: morningBrief.source === 'ai' ? 'Daily Brief · AI' : 'Daily Brief',
        headline: morningBrief.headline,
        detail: morningBrief.advice,
        suggestedTop3: morningBrief.suggestedTop3,
      });
      list.length = 0;
      list.push(...filtered.sort((a, b) => a.priority - b.priority));
    }

    // Filter out any suggestedTop3 items that are already pinned in Top 3
    for (let i = 0; i < list.length; i++) {
      const sig = list[i]!;
      if (sig.kind === 'morning_brief' && sig.suggestedTop3?.length) {
        list[i] = {
          ...sig,
          suggestedTop3: sig.suggestedTop3.filter((sug) => {
            if (sug.taskId && existingTop3IdSet.has(sug.taskId)) return false;
            return !existingTop3TitleSet.has(sug.title.trim().toLowerCase());
          }),
        };
      }
    }

    // Fallback when older cached payload lacks `signals`
    if (list.length === 0) {
      if (yesterdayNext.trim() && !top3AlreadyHasNext) {
        list.push({
          id: `first_move:${date}`,
          kind: 'first_move',
          priority: 22,
          label: 'First Move From Last Night',
          headline: yesterdayNext.trim(),
          yesterdayNext: yesterdayNext.trim(),
        });
      }
      if (missedYesterday && todayTier === 'empty') {
        list.push({
          id: `recovery:${date}`,
          kind: 'recovery',
          priority: 60,
          label: 'Never Miss Twice',
          headline: 'Fresh day — one priority or habit lights your momentum back up.',
        });
      }
      if (!yesterdayShutdownDone && dayPeriod !== 'evening') {
        list.push({
          id: `yesterday_unsealed:${yesterdayDate}`,
          kind: 'yesterday_unsealed',
          priority: 70,
          label: 'Yesterday Unsealed · 1-Day Grace Window',
          headline: 'Forgot to log anything last night? Review yesterday before it seals.',
          yesterdayDate,
        });
      }
    }

    return list;
  }, [
    serverSignals,
    morningBrief,
    date,
    yesterdayNext,
    top3AlreadyHasNext,
    missedYesterday,
    todayTier,
    yesterdayShutdownDone,
    dayPeriod,
    yesterdayDate,
    canPinTop3,
    top3Titles,
    top3Ids,
  ]);

  const visibleSignals = useMemo(
    () => effectiveSignals.filter((s) => !dismissedIds.has(s.id)),
    [effectiveSignals, dismissedIds],
  );

  if (visibleSignals.length === 0) {
    return null;
  }

  const safeIdx = activeIndex % visibleSignals.length;
  const signal = visibleSignals[safeIdx]!;

  const handleDismiss = (id: string) => {
    const next = new Set(dismissedIds);
    next.add(id);
    setDismissedIds(next);
    saveDismissedIds(date, next);
    setActiveIndex(0);
  };

  const runBusy = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
    }
  };

  const renderIcon = () => {
    switch (signal.kind) {
      case 'weekly_reset':
        return <CalendarCheck2 className="w-3.5 h-3.5" />;
      case 'morning_brief':
        return <Sparkles className="w-3.5 h-3.5" />;
      case 'phone_drift':
        return <Smartphone className="w-3.5 h-3.5" />;
      case 'stuck_task':
        return <AlertTriangle className="w-3.5 h-3.5" />;
      case 'sleep_drift':
        return <Moon className="w-3.5 h-3.5" />;
      case 'recovery':
        return <Flame className="w-3.5 h-3.5" />;
      default:
        return <ArrowRight className="w-3.5 h-3.5" />;
    }
  };

  return (
    <div
      className="obsidian-tile px-4 py-3 space-y-2.5 text-xs"
      style={{ borderColor: 'var(--os-border-strong)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <span
            className="w-7 h-7 rounded-[9px] well flex items-center justify-center shrink-0"
            style={{ color: 'var(--os-signal)' }}
          >
            {renderIcon()}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className="os-mono text-[10px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                {signal.label}
              </span>
              {visibleSignals.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActiveIndex((i) => (i + 1) % visibleSignals.length)}
                  className="os-snap os-mono text-[10px] px-1.5 py-0.5 rounded-full well well-interactive cursor-pointer inline-flex items-center gap-0.5"
                  style={{ color: 'var(--os-ink-muted)' }}
                  title="Cycle active signals"
                >
                  <span>
                    {safeIdx + 1}/{visibleSignals.length}
                  </span>
                  <ChevronRight className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
            <div className="text-[13px] font-medium leading-snug" style={{ color: 'var(--os-ink)' }}>
              {signal.headline}
            </div>
            {signal.detail && (
              <div className="text-[11.5px] leading-snug mt-0.5" style={{ color: 'var(--os-ink-muted)' }}>
                {signal.detail}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {signal.kind === 'weekly_reset' && onOpenWeeklyReset && (
            <button
              type="button"
              onClick={onOpenWeeklyReset}
              className="os-snap chrome-btn px-2.5 py-1.5 rounded-[8px] font-semibold cursor-pointer inline-flex items-center gap-1"
            >
              <span>Seal Week</span>
            </button>
          )}
          {signal.kind === 'weekly_reset' && onStartVoiceRitual && (
            <button
              type="button"
              onClick={() => onStartVoiceRitual('weekly_reset')}
              className="os-snap px-2.5 py-1.5 well well-interactive cursor-pointer inline-flex items-center gap-1"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              <AudioLines className="w-3 h-3" />
              <span>Voice</span>
            </button>
          )}

          {signal.kind === 'morning_brief' && onStartVoiceRitual && (
            <button
              type="button"
              onClick={() => onStartVoiceRitual('morning_brief')}
              className="os-snap px-2.5 py-1.5 well well-interactive cursor-pointer inline-flex items-center gap-1"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              <AudioLines className="w-3 h-3" />
              <span>Voice Brief</span>
            </button>
          )}
          {signal.kind === 'morning_brief' && onRefreshBrief && (
            <button
              type="button"
              disabled={briefLoading}
              onClick={onRefreshBrief}
              title="Refresh daily brief"
              className="os-snap p-1.5 well well-interactive cursor-pointer disabled:opacity-45"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <RefreshCw className={`w-3 h-3 ${briefLoading ? 'animate-spin' : ''}`} />
            </button>
          )}

          {signal.kind === 'first_move' && canPinTop3 && signal.yesterdayNext && (
            <button
              type="button"
              disabled={busyKey === 'pin'}
              onClick={() => void runBusy('pin', () => onPinAsTop3(signal.yesterdayNext!))}
              className="os-snap chrome-btn px-2.5 py-1.5 rounded-[8px] font-semibold cursor-pointer inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Pin #1</span>
            </button>
          )}
          {signal.kind === 'first_move' && signal.yesterdayNext && (
            <button
              type="button"
              onClick={() => onStartFocus(signal.yesterdayNext!, false)}
              className="os-snap px-2.5 py-1.5 well well-interactive cursor-pointer inline-flex items-center gap-1.5"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              <Play className="w-3 h-3" />
              <span>Focus</span>
            </button>
          )}

          {signal.kind === 'phone_drift' && (
            <button
              type="button"
              onClick={() => onStartFocus('Deep Work Reset', true)}
              className="os-snap chrome-btn px-2.5 py-1.5 rounded-[8px] font-semibold cursor-pointer inline-flex items-center gap-1.5"
            >
              <Play className="w-3 h-3" />
              <span>Start 25m Focus</span>
            </button>
          )}

          {signal.kind === 'stuck_task' && signal.taskId && signal.taskTitle && (
            <>
              {onOpenCoachPrompt && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenCoachPrompt(
                      `My task "${signal.taskTitle}" has rolled over ${signal.rolloverCount ?? 3} times. Help me shrink it into one concrete 15-minute starter step, or decide if I should defer or drop it.`,
                    )
                  }
                  className="os-snap chrome-btn px-2.5 py-1.5 rounded-[8px] font-semibold cursor-pointer inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Shrink</span>
                </button>
              )}
              {onTriageStuckTask && (
                <>
                  <button
                    type="button"
                    disabled={busyKey === 'backlog'}
                    onClick={() =>
                      void runBusy('backlog', () => onTriageStuckTask(signal.taskId!, 'backlog'))
                    }
                    className="os-snap px-2 py-1.5 well well-interactive cursor-pointer os-mono text-[11px]"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    Backlog
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'drop'}
                    onClick={() =>
                      void runBusy('drop', () => onTriageStuckTask(signal.taskId!, 'drop'))
                    }
                    className="os-snap px-2 py-1.5 well well-interactive cursor-pointer os-mono text-[11px]"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    Drop
                  </button>
                </>
              )}
            </>
          )}

          {signal.kind === 'sleep_drift' && onOpenCoachPrompt && (
            <button
              type="button"
              onClick={() =>
                onOpenCoachPrompt(
                  `My recent sleep signal tripped (${signal.headline}). Help me adjust today's Top 3 scope and build a realistic wind-down plan tonight.`,
                )
              }
              className="os-snap px-2.5 py-1.5 well well-interactive cursor-pointer inline-flex items-center gap-1.5"
              style={{ color: 'var(--os-ink)' }}
            >
              <Sparkles className="w-3 h-3" />
              <span>Ask Coach</span>
            </button>
          )}

          {signal.kind === 'yesterday_unsealed' && (
            <button
              type="button"
              onClick={() => onReviewYesterday(signal.yesterdayDate ?? yesterdayDate)}
              className="os-snap os-mono text-[11px] px-2.5 py-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              Review yesterday
            </button>
          )}

          <button
            type="button"
            onClick={() => handleDismiss(signal.id)}
            aria-label="Dismiss signal"
            className="os-snap p-1 rounded-md hover:bg-white/[0.06] cursor-pointer"
            style={{ color: 'var(--os-ink-dim)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 1-tap Top 3 suggestion chips on Morning Brief */}
      {signal.kind === 'morning_brief' &&
        canPinTop3 &&
        signal.suggestedTop3 &&
        signal.suggestedTop3.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1.5 pt-2"
            style={{ borderTop: '1px solid var(--os-border-subtle)' }}
          >
            <span className="os-mono text-[10px] uppercase tracking-[0.07em] mr-1" style={{ color: 'var(--os-ink-dim)' }}>
              Suggested Top 3:
            </span>
            {signal.suggestedTop3.slice(0, 3).map((sug, i) => {
              const key = `sug-${i}`;
              return (
                <button
                  key={`${sug.title}-${i}`}
                  type="button"
                  disabled={busyKey === key}
                  onClick={() =>
                    void runBusy(key, () => onPinAsTop3(sug.title, sug.taskId ?? null))
                  }
                  className="os-snap px-2.5 py-1 rounded-full well well-interactive cursor-pointer inline-flex items-center gap-1 text-[11.5px]"
                  style={{ color: 'var(--os-ink-secondary)' }}
                >
                  <Plus className="w-3 h-3" style={{ color: 'var(--os-signal)' }} />
                  <span className="max-w-[200px] truncate">{sug.title}</span>
                </button>
              );
            })}
          </div>
        )}
    </div>
  );
}
