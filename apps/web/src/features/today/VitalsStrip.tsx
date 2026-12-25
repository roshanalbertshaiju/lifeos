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
    <div className="grid grid-cols-2 lg:grid-cols-12 gap-3">
      {/* Sleep (5 cols desktop, full width mobile) */}
      <ObsidianTile className="p-3.5 col-span-2 lg:col-span-5 flex flex-col justify-between">
        <div className="flex items-center justify-between text-xs" style={{ color: 'var(--os-ink-muted)' }}>
          <span className="os-mono">
            Sleep · {formatClock(dailyLog.sleepStart)} → {formatClock(dailyLog.sleepEnd)}
          </span>
          <button
            type="button"
            onClick={cycleSleepQuality}
            title="Tap to cycle sleep quality (1-5)"
            className="os-snap os-mono px-1.5 py-0.5 rounded cursor-pointer hover:bg-white/5"
            style={{ color: dailyLog.sleepQuality ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}
          >
            ★ {dailyLog.sleepQuality ?? '–'}/5
          </button>
        </div>

        <div className="flex items-end justify-between mt-2.5 gap-2">
          <div className="os-display os-mono text-2xl leading-none">
            {formatMinutesAsHm(sleepMins)}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => nudgeSleep(-15)}
              className="os-snap os-mono text-xs px-2 py-1 well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              -15m
            </button>
            <button
              type="button"
              onClick={() => nudgeSleep(15)}
              className="os-snap os-mono text-xs px-2 py-1 well cursor-pointer"
              style={{ color: 'var(--os-ink)' }}
            >
              +15m
            </button>
          </div>
        </div>
      </ObsidianTile>

      {/* Phone Screen Time (3 cols desktop) */}
      <ObsidianTile className="p-3.5 col-span-1 lg:col-span-3 flex flex-col justify-between">
        <div className="flex items-center justify-between text-xs" style={{ color: 'var(--os-ink-muted)' }}>
          <span>Phone</span>
          <span className="os-mono capitalize" style={{ color: 'var(--os-ink-dim)' }}>
            {screenTimeSource}
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline gap-1">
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
            className="os-display os-mono text-xl w-16 bg-transparent focus:outline-none"
            style={{ color: 'var(--os-ink)' }}
          />
          <span className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
            mins
          </span>
        </div>
      </ObsidianTile>

      {/* Energy Score 1-5 (2 cols desktop) */}
      <ObsidianTile className="p-3.5 col-span-1 lg:col-span-2 flex flex-col justify-between">
        <span className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
          Energy
        </span>
        <div className="mt-2.5 flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => {
            const active = (dailyLog.energyScore ?? 0) >= n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => onPatchDailyLog({ energyScore: n })}
                aria-label={`Energy ${n}`}
                className={`os-snap w-5 h-6 rounded text-xs os-mono cursor-pointer ${
                  active ? 'chrome-btn font-semibold' : ''
                }`}
                style={
                  active
                    ? undefined
                    : {
                        background: 'var(--os-inset-bg)',
                        color: 'var(--os-ink-dim)',
                        border: '1px solid var(--os-border)',
                      }
                }
              >
                {n}
              </button>
            );
          })}
        </div>
      </ObsidianTile>

      {/* Bodyweight (2 cols desktop, full width mobile) */}
      <ObsidianTile className="p-3.5 col-span-2 lg:col-span-2 flex lg:flex-col items-center lg:items-start justify-between">
        <span className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
          Weight
        </span>
        <div className="lg:mt-2.5 flex items-baseline gap-1">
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
            className="os-display os-mono text-xl w-16 bg-transparent focus:outline-none text-right lg:text-left"
            style={{ color: 'var(--os-ink)' }}
          />
          <span className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
            {weightUnit}
          </span>
        </div>
      </ObsidianTile>
    </div>
  );
}
