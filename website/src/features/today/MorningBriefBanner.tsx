import { useState } from 'react';
import { ArrowRight, Flame, Play, Plus, X } from 'lucide-react';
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
  onPinAsTop3: (title: string) => Promise<void>;
  onStartFocus: (label: string) => void;
  onReviewYesterday: (yesterdayDate: string) => void;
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
  onPinAsTop3,
  onStartFocus,
  onReviewYesterday,
}: MorningBriefBannerProps) {
  const storageKey = `daily-os-brief-dismissed-${date}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [pinning, setPinning] = useState(false);

  const hasYesterdayNext = Boolean(yesterdayNext.trim()) && !top3AlreadyHasNext;
  const showRecovery = missedYesterday && todayTier === 'empty';
  const showYesterdayReview = !yesterdayShutdownDone && dayPeriod !== 'evening';

  if (dismissed || (!hasYesterdayNext && !showRecovery && !showYesterdayReview)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage quota errors
    }
  };

  const handlePin = async () => {
    if (!yesterdayNext.trim() || pinning) return;
    setPinning(true);
    try {
      await onPinAsTop3(yesterdayNext.trim());
    } finally {
      setPinning(false);
    }
  };

  return (
    <div
      className="obsidian-tile px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
      style={{ borderColor: 'var(--os-border-strong)' }}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span
          className="w-7 h-7 rounded-[9px] well flex items-center justify-center shrink-0"
          style={{ color: 'var(--os-signal)' }}
        >
          {showRecovery ? <Flame className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
        </span>

        <div className="min-w-0">
          {hasYesterdayNext ? (
            <>
              <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                First Move From Last Night
              </div>
              <div className="text-[13px] font-medium truncate" style={{ color: 'var(--os-ink)' }}>
                {yesterdayNext}
              </div>
            </>
          ) : showRecovery ? (
            <>
              <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                Never Miss Twice
              </div>
              <div className="text-[13px]" style={{ color: 'var(--os-ink-secondary)' }}>
                Fresh day — one priority or habit lights your momentum back up.
              </div>
            </>
          ) : (
            <>
              <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                Yesterday Unsealed · 1-Day Grace Window
              </div>
              <div className="text-[13px]" style={{ color: 'var(--os-ink-secondary)' }}>
                Forgot to log anything last night? Review yesterday before it seals.
              </div>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {hasYesterdayNext && canPinTop3 && (
          <button
            type="button"
            disabled={pinning}
            onClick={() => void handlePin()}
            className="os-snap chrome-btn px-2.5 py-1.5 rounded-[8px] font-semibold cursor-pointer inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Pin #1</span>
          </button>
        )}
        {hasYesterdayNext && (
          <button
            type="button"
            onClick={() => onStartFocus(yesterdayNext)}
            className="os-snap px-2.5 py-1.5 well well-interactive cursor-pointer inline-flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-secondary)' }}
          >
            <Play className="w-3 h-3" />
            <span>Focus</span>
          </button>
        )}
        {showYesterdayReview && (
          <button
            type="button"
            onClick={() => onReviewYesterday(yesterdayDate)}
            className="os-snap os-mono text-[11px] px-2.5 py-1.5 well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink-secondary)' }}
          >
            Review yesterday
          </button>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss morning brief"
          className="os-snap p-1 rounded-md hover:bg-white/[0.06] cursor-pointer"
          style={{ color: 'var(--os-ink-dim)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
