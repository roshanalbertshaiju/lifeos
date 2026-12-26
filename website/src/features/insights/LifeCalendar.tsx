import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import { formatMinutesAsHm, getIsoWeekday, getLogicalDate, getMonthKey } from '@daily-os/shared/domain';
import { api, type CalendarDayCellDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { WATER_BLUE } from '@/features/today/WaterModal';

interface LifeCalendarProps {
  onSelectDate: (date: string, opts?: { openGraceEdit?: boolean }) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function DayCell({
  cell,
  onClick,
  onHover,
}: {
  cell: CalendarDayCellDto;
  onClick: () => void;
  onHover: () => void;
}) {
  const dayNum = Number(cell.date.slice(8, 10));
  const r = 14;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, cell.score));
  const offset = circ * (1 - pct / 100);

  const ringStroke =
    cell.tier === 'full_sweep'
      ? '#FFFFFF'
      : cell.tier === 'strong'
        ? '#DEDEE6'
        : cell.tier === 'showed_up'
          ? '#9696A4'
          : 'rgba(255,255,255,0.08)';

  const title = cell.isFuture
    ? cell.date
    : `${cell.date} · ${cell.score}% (${cell.top3Done}/${cell.top3Total} Top 3 · ${cell.habitsDone}/${cell.habitsTotal} habits${
        cell.workoutCount > 0 ? ` · ${cell.workoutCount} workout` : ''
      })`;

  return (
    <button
      type="button"
      disabled={cell.isFuture}
      onClick={onClick}
      onMouseEnter={onHover}
      title={title}
      className={`os-snap group relative flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 rounded-[12px] transition-all ${
        cell.isFuture
          ? 'opacity-25 cursor-default'
          : cell.isToday
            ? 'shadow-item cursor-pointer'
            : 'well well-interactive cursor-pointer'
      }`}
      style={{
        borderColor: cell.isToday
          ? 'var(--os-border-strong)'
          : cell.tier === 'full_sweep'
            ? 'rgba(255,255,255,0.16)'
            : undefined,
      }}
    >
      {/* Score Ring + Day Number */}
      <div className="relative w-9 h-9 flex items-center justify-center">
        <svg viewBox="0 0 36 36" className="w-full h-full">
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            stroke="var(--os-border)"
            strokeWidth="2.4"
          />
          {!cell.isFuture && pct > 0 && (
            <circle
              cx="18"
              cy="18"
              r={r}
              fill="none"
              stroke={ringStroke}
              strokeWidth={cell.tier === 'full_sweep' ? '2.8' : '2.4'}
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              transform="rotate(-90 18 18)"
              style={{
                filter:
                  cell.tier === 'full_sweep'
                    ? 'drop-shadow(0 0 4px rgba(255,255,255,0.4))'
                    : undefined,
              }}
            />
          )}
        </svg>
        <span
          className="absolute os-mono text-[11.5px] font-medium"
          style={{
            color: cell.isToday
              ? 'var(--os-ink)'
              : cell.tier !== 'empty'
                ? 'var(--os-ink-secondary)'
                : 'var(--os-ink-dim)',
          }}
        >
          {dayNum}
        </span>
      </div>

      {/* Micro-Telemetry Pips: Shutdown · Water · Workout/PR */}
      <div className="h-1.5 flex items-center justify-center gap-1">
        {!cell.isFuture && (
          <>
            {cell.shutdownDone && (
              <span
                className="w-1 h-1 rounded-full"
                style={{ background: 'var(--os-signal)', opacity: 0.9 }}
                title="Shutdown sealed"
              />
            )}
            {cell.waterHit && (
              <span
                className="w-1 h-1 rounded-full"
                style={{ background: WATER_BLUE }}
                title="Hydration goal hit"
              />
            )}
            {cell.workoutCount > 0 && (
              <span
                className="w-1.5 h-1.5 rotate-45 rounded-[1px]"
                style={{
                  background: cell.prCount > 0 ? '#FFFFFF' : 'var(--os-ink-secondary)',
                  boxShadow: cell.prCount > 0 ? '0 0 4px rgba(255,255,255,0.65)' : undefined,
                }}
                title={cell.prCount > 0 ? `Workout + ${cell.prCount} PR` : 'Workout completed'}
              />
            )}
          </>
        )}
      </div>

      {/* Subtle Grace Indicator on Yesterday if unsealed */}
      {cell.isGraceEditable && !cell.shutdownDone && (
        <span
          className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
          style={{ background: 'var(--os-ink-muted)' }}
          title="Yesterday · Grace edit available"
        />
      )}
    </button>
  );
}

export function LifeCalendar({ onSelectDate }: LifeCalendarProps) {
  const queryClient = useQueryClient();
  const currentMonthKey = useMemo(() => getMonthKey(getLogicalDate(new Date(), 4)), []);
  const [month, setMonth] = useState(currentMonthKey);

  const calQuery = useQuery({
    queryKey: ['calendar', month],
    queryFn: () => api.getCalendar(month),
    placeholderData: keepPreviousData,
  });

  const prefetchMonth = (targetMonth: string) => {
    void queryClient.prefetchQuery({
      queryKey: ['calendar', targetMonth],
      queryFn: () => api.getCalendar(targetMonth),
    });
  };

  const prefetchDay = (date: string) => {
    void queryClient.prefetchQuery({
      queryKey: ['day-dossier', date],
      queryFn: () => api.getDayDossier(date),
    });
  };

  const data = calQuery.data;
  const maxMonth = data ? getMonthKey(data.today) : currentMonthKey;
  const canGoNext = month < maxMonth;

  const leadingBlanks = useMemo(() => {
    const firstDate = data?.days[0]?.date ?? `${month}-01`;
    return Math.max(0, getIsoWeekday(firstDate) - 1);
  }, [data?.days, month]);

  return (
    <ObsidianTile variant="raised" className="p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonthKey(m, -1))}
              onMouseEnter={() => prefetchMonth(shiftMonthKey(month, -1))}
              aria-label="Previous month"
              className="os-snap p-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => canGoNext && setMonth((m) => shiftMonthKey(m, 1))}
              onMouseEnter={() => canGoNext && prefetchMonth(shiftMonthKey(month, 1))}
              aria-label="Next month"
              className="os-snap p-1.5 well well-interactive cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div>
            <p className="os-mono text-[10.5px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
              Life Ledger · Tap any day for stats
            </p>
            <h2 className="os-display text-base sm:text-[17px]" style={{ color: 'var(--os-ink)' }}>
              {formatMonthLabel(month)}
            </h2>
          </div>
          {month !== maxMonth && (
            <button
              type="button"
              onClick={() => setMonth(maxMonth)}
              className="os-snap os-mono text-[11px] px-2.5 py-1 well well-interactive cursor-pointer ml-1"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              Current
            </button>
          )}
        </div>

        {/* Momentum & Month Telemetry Pills */}
        {data && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] os-mono">
            <span
              className="px-2.5 py-1 rounded-full well inline-flex items-center gap-1.5"
              style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
              title="Active streak & 14-day rolling momentum"
            >
              <Flame className="w-3 h-3" />
              <strong>{data.summary.activeStreak}d</strong>
              <span style={{ color: 'var(--os-ink-dim)' }}>·</span>
              <span style={{ color: 'var(--os-ink-secondary)' }}>{data.summary.momentum14dPct}% 14d</span>
            </span>
            <span className="px-2.5 py-1 rounded-full well" style={{ color: 'var(--os-ink-secondary)' }}>
              {data.summary.monthAvgScore}% avg
            </span>
            <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full well" style={{ color: 'var(--os-ink-muted)' }}>
              {data.summary.fullSweepCount} sweeps · {formatMinutesAsHm(data.summary.totalFocusMins)} focus
            </span>
          </div>
        )}
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center">
        {WEEKDAYS.map((w) => (
          <div
            key={w}
            className="os-mono text-[10px] uppercase tracking-[0.09em] py-0.5"
            style={{ color: 'var(--os-ink-dim)' }}
          >
            {w}
          </div>
        ))}
      </div>

      {/* Month Grid */}
      {calQuery.isLoading && !data ? (
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {Array.from({ length: 35 }).map((_, i) => (
            <div key={i} className="h-14 rounded-[12px] well animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {Array.from({ length: leadingBlanks }).map((_, idx) => (
            <div key={`blank-${idx}`} aria-hidden="true" />
          ))}
          {(data?.days ?? []).map((cell) => (
            <DayCell
              key={cell.date}
              cell={cell}
              onHover={() => !cell.isFuture && prefetchDay(cell.date)}
              onClick={() => !cell.isFuture && onSelectDate(cell.date)}
            />
          ))}
        </div>
      )}

      {/* Legend Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pt-2.5 os-mono text-[10.5px]"
        style={{ borderTop: '1px solid var(--os-border-subtle)', color: 'var(--os-ink-dim)' }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--os-signal)' }} />
            Shutdown
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: WATER_BLUE }} />
            Water Goal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rotate-45 rounded-[1px]" style={{ background: 'var(--os-ink-secondary)' }} />
            Workout / PR
          </span>
        </div>
        <span>Yesterday supports Grace Edit · Older days sealed</span>
      </div>
    </ObsidianTile>
  );
}
