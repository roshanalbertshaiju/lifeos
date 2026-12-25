import { useEffect, useState } from 'react';
import { addDays, calculateSleepMinutes, formatMinutesAsHm } from '@daily-os/shared';
import type { DailyLogDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface VitalsStripProps {
  date: string;
  dailyLog: DailyLogDto;
  latestBodyweightKg: number | null;
  weightUnit: 'kg' | 'lb';
  screenTimeSource: 'manual' | 'telemetry';
  onPatchDailyLog: (patch: Record<string, unknown>) => void;
}

function formatClock(iso: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

const ENERGY_BAR_HEIGHTS = [42, 56, 70, 85, 100];

export function VitalsStrip({
  date,
  dailyLog,
  latestBodyweightKg,
  weightUnit,
  screenTimeSource,
  onPatchDailyLog,
}: VitalsStripProps) {
  const [phoneInput, setPhoneInput] = useState(
    dailyLog.phoneMinsManual != null ? String(dailyLog.phoneMinsManual) : '',
  );
  const [bwInput, setBwInput] = useState(
    dailyLog.bodyweightKg != null ? String(dailyLog.bodyweightKg) : '',
  );

  useEffect(() => {
    setPhoneInput(dailyLog.phoneMinsManual != null ? String(dailyLog.phoneMinsManual) : '');
  }, [dailyLog.phoneMinsManual, date]);

  useEffect(() => {
    setBwInput(dailyLog.bodyweightKg != null ? String(dailyLog.bodyweightKg) : '');
  }, [dailyLog.bodyweightKg, date]);

  const sleepMins = calculateSleepMinutes(dailyLog.sleepStart, dailyLog.sleepEnd);

  const nudgeSleep = (deltaMins: number) => {
    if (!dailyLog.sleepStart || !dailyLog.sleepEnd) {
      const prevDay = addDays(date, -1);
      const start = new Date(`${prevDay}T23:30:00.000Z`);
      const end = new Date(start.getTime() + Math.max(60, 450 + deltaMins) * 60_000);
      onPatchDailyLog({
        sleepStart: start.toISOString(),
        sleepEnd: end.toISOString(),
        sleepQuality: dailyLog.sleepQuality ?? 4,
      });
      return;
    }
    const startMs = Date.parse(dailyLog.sleepStart);
    const endMs = Date.parse(dailyLog.sleepEnd) + deltaMins * 60_000;
    if (endMs <= startMs + 30 * 60_000) return;
    onPatchDailyLog({ sleepEnd: new Date(endMs).toISOString() });
  };

  const cycleSleepQuality = () => {
    const next = !dailyLog.sleepQuality || dailyLog.sleepQuality >= 5 ? 1 : dailyLog.sleepQuality + 1;
    onPatchDailyLog({ sleepQuality: next });
  };

  const commitPhone = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) {
      onPatchDailyLog({ phoneMinsManual: null });
      return;
    }
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(num) && num >= 0 && num <= 1440) {
      onPatchDailyLog({ phoneMinsManual: num });
    }
  };

  const commitBodyweight = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) {
      onPatchDailyLog({ bodyweightKg: null });
      return;
    }
    const num = Number.parseFloat(trimmed);
    if (!Number.isNaN(num) && num >= 20 && num <= 350) {
      onPatchDailyLog({ bodyweightKg: num });
    }
  };

  return (
    <div className="grid grid-cols-2 lg:grid-cols-12 gap-3.5">
      {/* Sleep (4 cols desktop, full width mobile) */}
      <ObsidianTile className="p-4 col-span-2 lg:col-span-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="os-mono text-[11px] uppercase tracking-[0.08em]"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Sleep
            </span>
            <span className="os-mono text-[11px] truncate" style={{ color: 'var(--os-ink-dim)' }}>
              {formatClock(dailyLog.sleepStart)} → {formatClock(dailyLog.sleepEnd)}
            </span>
          </div>
          <button
            type="button"
            onClick={cycleSleepQuality}
            title="Tap to cycle sleep quality (1-5)"
            className="os-snap os-mono text-[11px] px-2 py-0.5 well well-interactive cursor-pointer shrink-0"
            style={{ color: dailyLog.sleepQuality ? 'var(--os-ink-secondary)' : 'var(--os-ink-dim)' }}
          >
            ★ {dailyLog.sleepQuality ?? '–'}/5
          </button>
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="os-display os-mono text-[23px] leading-none" style={{ color: 'var(--os-ink)' }}>
            {formatMinutesAsHm(sleepMins)}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => nudgeSleep(-15)}
              className="os-snap os-mono text-[11px] px-2 py-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              -15m
            </button>
            <button
              type="button"
              onClick={() => nudgeSleep(15)}
              className="os-snap os-mono text-[11px] px-2 py-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              +15m
            </button>
          </div>
        </div>
      </ObsidianTile>

      {/* Phone Screen Time (3 cols desktop) */}
      <ObsidianTile className="p-4 col-span-1 lg:col-span-3 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-1">
          <span
            className="os-mono text-[11px] uppercase tracking-[0.08em]"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            Phone
          </span>
          <span className="os-mono text-[10px] capitalize" style={{ color: 'var(--os-ink-dim)' }}>
            {screenTimeSource}
          </span>
        </div>
        <label className="well well-interactive px-3 py-1.5 flex items-baseline justify-between gap-1.5 cursor-text">
          <input
            type="number"
            min={0}
            max={1440}
            value={phoneInput}
            placeholder="0"
            onChange={(e) => setPhoneInput(e.target.value)}
            onBlur={() => commitPhone(phoneInput)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            aria-label="Phone screen time in minutes"
            className="os-display os-mono text-[20px] leading-none w-full min-w-0 bg-transparent focus:outline-none"
            style={{ color: 'var(--os-ink)' }}
          />
          <span className="os-mono text-[11px] shrink-0" style={{ color: 'var(--os-ink-dim)' }}>
            min
          </span>
        </label>
      </ObsidianTile>

      {/* Energy Score 1-5 Precision Bar Gauge (2 cols desktop) */}
      <ObsidianTile className="p-4 col-span-1 lg:col-span-2 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-1">
          <span
            className="os-mono text-[11px] uppercase tracking-[0.08em]"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            Energy
          </span>
          <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
            {dailyLog.energyScore ?? '–'}/5
          </span>
        </div>
        <div
          className="well px-2.5 py-2 flex items-end justify-between gap-1.5 h-[36px]"
          role="group"
          aria-label="Energy level"
        >
          {[1, 2, 3, 4, 5].map((n, idx) => {
            const active = (dailyLog.energyScore ?? 0) >= n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => onPatchDailyLog({ energyScore: n })}
                aria-label={`Energy ${n}`}
                aria-pressed={active}
                title={`Set energy ${n}/5`}
                className="os-snap flex-1 h-full flex items-end cursor-pointer group"
              >
                <span
                  className="w-full rounded-[3px] transition-all duration-150"
                  style={{
                    height: `${ENERGY_BAR_HEIGHTS[idx]}%`,
                    background: active ? 'var(--os-signal)' : 'rgba(255, 255, 255, 0.08)',
                    boxShadow: active ? '0 0 8px rgba(255, 255, 255, 0.22)' : 'none',
                  }}
                />
              </button>
            );
          })}
        </div>
      </ObsidianTile>

      {/* Bodyweight (3 cols desktop, full width mobile) */}
      <ObsidianTile className="p-4 col-span-2 lg:col-span-3 flex lg:flex-col items-center lg:items-stretch justify-between gap-3">
        <span
          className="os-mono text-[11px] uppercase tracking-[0.08em]"
          style={{ color: 'var(--os-ink-muted)' }}
        >
          Weight
        </span>
        <label className="well well-interactive px-3 py-1.5 flex items-baseline justify-between gap-1.5 cursor-text min-w-[110px] lg:min-w-0">
          <input
            type="number"
            step="0.1"
            min={20}
            max={350}
            value={bwInput}
            placeholder={latestBodyweightKg != null ? String(latestBodyweightKg) : '—'}
            onChange={(e) => setBwInput(e.target.value)}
            onBlur={() => commitBodyweight(bwInput)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            aria-label="Bodyweight"
            className="os-display os-mono text-[20px] leading-none w-full min-w-0 bg-transparent focus:outline-none text-right lg:text-left"
            style={{ color: 'var(--os-ink)' }}
          />
          <span className="os-mono text-[11px] shrink-0" style={{ color: 'var(--os-ink-dim)' }}>
            {weightUnit}
          </span>
        </label>
      </ObsidianTile>
    </div>
  );
}
