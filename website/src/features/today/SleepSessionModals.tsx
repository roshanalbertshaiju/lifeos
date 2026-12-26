import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import {
  formatMinutesAsHm,
  getSleepTargetDate,
  parseWallClockUtcToLocal,
  resolveBedtimeLocal,
  resolveWakeTimeLocal,
  toWallClockUtcIso,
} from '@daily-os/shared/domain';
import type { ActiveSleepDto } from '@/lib/api';

const QUALITY_OPTIONS = [
  { score: 1, label: 'Rough' },
  { score: 2, label: 'Light' },
  { score: 3, label: 'Okay' },
  { score: 4, label: 'Good' },
  { score: 5, label: 'Deep' },
] as const;

function formatLocalClock(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatReadableIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

interface GoingToSleepModalProps {
  open: boolean;
  isEditing?: boolean;
  initialBedtimeIso?: string | null;
  saving?: boolean;
  onClose: () => void;
  onConfirm: (payload: { targetDate: string; sleepStart: string }) => void;
}

export function GoingToSleepModal({
  open,
  isEditing = false,
  initialBedtimeIso,
  saving = false,
  onClose,
  onConfirm,
}: GoingToSleepModalProps) {
  const [bedtimeLocal, setBedtimeLocal] = useState<Date>(() => new Date());
  const [preset, setPreset] = useState<string>('now');

  useEffect(() => {
    if (!open) return;
    const parsed = parseWallClockUtcToLocal(initialBedtimeIso);
    if (parsed) {
      setBedtimeLocal(parsed);
      setPreset('custom');
    } else {
      const now = new Date();
      now.setSeconds(0, 0);
      setBedtimeLocal(now);
      setPreset('now');
    }
  }, [open, initialBedtimeIso]);

  if (!open) return null;

  const applyOffset = (deltaMins: number, key: string) => {
    const next = new Date();
    next.setSeconds(0, 0);
    next.setMinutes(next.getMinutes() + deltaMins);
    setBedtimeLocal(next);
    setPreset(key);
  };

  const handleTimeInput = (value: string) => {
    const [h, m] = value.split(':').map(Number);
    if (h == null || m == null || Number.isNaN(h) || Number.isNaN(m)) return;
    setBedtimeLocal(resolveBedtimeLocal(new Date(), h, m));
    setPreset('custom');
  };

  const clock = formatLocalClock(bedtimeLocal);
  const targetDate = getSleepTargetDate(bedtimeLocal);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 4, 6, 0.86)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="obsidian-tile obsidian-tile-raised w-full max-w-md p-6 space-y-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-muted)' }}>
              {isEditing ? 'Update Bedtime' : 'Bedtime · Sleep Mode'}
            </p>
            <h2 className="os-display text-lg mt-0.5" style={{ color: 'var(--os-ink)' }}>
              {isEditing ? 'Adjust Bedtime' : 'Going to Sleep'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer os-mono"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            Close
          </button>
        </div>

        <div
          className="well p-4 flex items-center justify-between gap-4"
          style={{ borderColor: 'var(--os-border-strong)' }}
        >
          <div>
            <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
              Bedtime
            </div>
            <input
              type="time"
              value={clock}
              onChange={(e) => handleTimeInput(e.target.value)}
              aria-label="Bedtime"
              className="os-mono text-3xl font-semibold bg-transparent focus:outline-none mt-1"
              style={{ color: 'var(--os-ink)' }}
            />
          </div>
          <div className="text-right space-y-2">
            <Moon className="w-5 h-5 ml-auto" style={{ color: 'var(--os-signal)' }} />
            <div className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
              For {formatReadableIso(targetDate)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            ['now', 'Now', 0],
            ['-15', '-15m', -15],
            ['-30', '-30m', -30],
            ['+15', '+15m', 15],
            ['+30', '+30m', 30],
          ].map(([key, label, mins]) => {
            const active = preset === key;
            return (
              <button
                key={key as string}
                type="button"
                onClick={() => applyOffset(mins as number, key as string)}
                className="os-snap os-mono text-[11px] px-2.5 py-1.5 rounded-[8px] cursor-pointer"
                style={{
                  background: active ? 'var(--os-inset-active)' : 'var(--os-well-bg)',
                  color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                  border: `1px solid ${active ? 'var(--os-border-strong)' : 'var(--os-border)'}`,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <p className="text-xs leading-relaxed" style={{ color: 'var(--os-ink-muted)' }}>
          Tomorrow morning, Daily OS will ask when you woke up and how your sleep was—synced across your phone and web.
        </p>

        <button
          type="button"
          disabled={saving}
          onClick={() =>
            onConfirm({
              targetDate,
              sleepStart: toWallClockUtcIso(bedtimeLocal),
            })
          }
          className="os-snap chrome-btn w-full py-2.5 rounded-[10px] text-xs font-semibold cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Moon className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving...' : isEditing ? `Save Bedtime · ${clock}` : `Goodnight · Sleep at ${clock}`}</span>
        </button>
      </div>
    </div>
  );
}

interface WakeCheckinModalProps {
  open: boolean;
  session: ActiveSleepDto | null;
  saving?: boolean;
  onLater: () => void;
  onConfirm: (payload: {
    targetDate: string;
    sleepStart: string;
    sleepEnd: string;
    sleepQuality: number;
  }) => void;
}

export function WakeCheckinModal({
  open,
  session,
  saving = false,
  onLater,
  onConfirm,
}: WakeCheckinModalProps) {
  const [bedtimeLocal, setBedtimeLocal] = useState<Date>(() => new Date());
  const [wakeLocal, setWakeLocal] = useState<Date>(() => new Date());
  const [wakePreset, setWakePreset] = useState<string>('now');
  const [quality, setQuality] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !session) return;
    const now = new Date();
    now.setSeconds(0, 0);
    const bed = parseWallClockUtcToLocal(session.sleepStart) ?? new Date(now.getTime() - 450 * 60_000);
    setBedtimeLocal(bed);
    setWakeLocal(now.getTime() > bed.getTime() ? now : new Date(bed.getTime() + 30 * 60_000));
    setWakePreset('now');
    setQuality(null);
  }, [open, session]);

  if (!open || !session) return null;

  const durationMins = Math.max(
    0,
    Math.round((wakeLocal.getTime() - bedtimeLocal.getTime()) / 60_000),
  );

  const applyWakeOffset = (deltaMins: number, key: string) => {
    const next = new Date();
    next.setSeconds(0, 0);
    next.setMinutes(next.getMinutes() + deltaMins);
    if (next.getTime() <= bedtimeLocal.getTime()) return;
    setWakeLocal(next);
    setWakePreset(key);
  };

  const handleWakeInput = (value: string) => {
    const [h, m] = value.split(':').map(Number);
    if (h == null || m == null || Number.isNaN(h) || Number.isNaN(m)) return;
    setWakeLocal(resolveWakeTimeLocal(bedtimeLocal, h, m, new Date()));
    setWakePreset('custom');
  };

  const handleBedInput = (value: string) => {
    const [h, m] = value.split(':').map(Number);
    if (h == null || m == null || Number.isNaN(h) || Number.isNaN(m)) return;
    const nextBed = new Date(
      bedtimeLocal.getFullYear(),
      bedtimeLocal.getMonth(),
      bedtimeLocal.getDate(),
      h,
      m,
      0,
      0,
    );
    while (nextBed.getTime() >= wakeLocal.getTime()) {
      nextBed.setDate(nextBed.getDate() - 1);
    }
    while (wakeLocal.getTime() - nextBed.getTime() >= 24 * 60 * 60_000) {
      nextBed.setDate(nextBed.getDate() + 1);
    }
    setBedtimeLocal(nextBed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 4, 6, 0.88)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onLater();
      }}
    >
      <div className="obsidian-tile obsidian-tile-raised w-full max-w-md p-6 space-y-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-muted)' }}>
              Good Morning · Sleep Check-in
            </p>
            <h2 className="os-display text-lg mt-0.5" style={{ color: 'var(--os-ink)' }}>
              How was your sleep?
            </h2>
          </div>
          <Sun className="w-5 h-5" style={{ color: 'var(--os-signal)' }} />
        </div>

        {/* Live Sleep Window Summary */}
        <div className="well p-4 space-y-3" style={{ borderColor: 'var(--os-border-strong)' }}>
          <div className="flex items-baseline justify-between">
            <span className="os-mono text-3xl font-semibold" style={{ color: 'var(--os-ink)' }}>
              {formatMinutesAsHm(durationMins)}
            </span>
            <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
              {formatReadableIso(session.date)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex-1 well well-interactive px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                Bed
              </span>
              <input
                type="time"
                value={formatLocalClock(bedtimeLocal)}
                onChange={(e) => handleBedInput(e.target.value)}
                aria-label="Bedtime"
                className="os-mono text-xs bg-transparent focus:outline-none w-[72px]"
                style={{ color: 'var(--os-ink-secondary)' }}
              />
            </label>
            <span className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              →
            </span>
            <label
              className="flex-1 well well-interactive px-2.5 py-1.5 flex items-center justify-between gap-1"
              style={{ borderColor: 'var(--os-border-strong)' }}
            >
              <span className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-muted)' }}>
                Woke
              </span>
              <input
                type="time"
                value={formatLocalClock(wakeLocal)}
                onChange={(e) => handleWakeInput(e.target.value)}
                aria-label="Wake time"
                className="os-mono text-xs font-semibold bg-transparent focus:outline-none w-[72px]"
                style={{ color: 'var(--os-ink)' }}
              />
            </label>
          </div>
        </div>

        {/* Wake Time Presets */}
        <div className="space-y-2">
          <div className="os-mono text-[10px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
            When did you wake up?
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              ['now', 'Just now', 0],
              ['-15', '-15m', -15],
              ['-30', '-30m', -30],
              ['-60', '-1h', -60],
            ].map(([key, label, mins]) => {
              const active = wakePreset === key;
              return (
                <button
                  key={key as string}
                  type="button"
                  onClick={() => applyWakeOffset(mins as number, key as string)}
                  className="os-snap os-mono text-[11px] px-2.5 py-1.5 rounded-[8px] cursor-pointer"
                  style={{
                    background: active ? 'var(--os-inset-active)' : 'var(--os-well-bg)',
                    color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    border: `1px solid ${active ? 'var(--os-border-strong)' : 'var(--os-border)'}`,
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sleep Quality Rating (1-5) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="os-mono text-[10px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
              How was your sleep?
            </span>
            <span className="os-mono text-[11px]" style={{ color: quality ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}>
              {quality ? `★ ${quality}/5` : 'Select 1–5'}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {QUALITY_OPTIONS.map((opt) => {
              const active = quality === opt.score;
              return (
                <button
                  key={opt.score}
                  type="button"
                  onClick={() => setQuality(opt.score)}
                  className="os-snap py-2.5 rounded-[10px] flex flex-col items-center gap-0.5 cursor-pointer"
                  style={{
                    background: active ? 'var(--os-inset-active)' : 'var(--os-well-bg)',
                    border: `1px solid ${active ? 'var(--os-border-strong)' : 'var(--os-border)'}`,
                  }}
                >
                  <span
                    className="os-mono text-base font-semibold"
                    style={{ color: active ? 'var(--os-ink)' : 'var(--os-ink-secondary)' }}
                  >
                    {opt.score}
                  </span>
                  <span className="text-[10px]" style={{ color: active ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}>
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onLater}
            className="os-snap px-4 py-2.5 well well-interactive text-xs cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            Later
          </button>
          <button
            type="button"
            disabled={saving || quality == null || durationMins <= 0}
            onClick={() => {
              if (quality == null) return;
              onConfirm({
                targetDate: session.date,
                sleepStart: toWallClockUtcIso(bedtimeLocal),
                sleepEnd: toWallClockUtcIso(wakeLocal),
                sleepQuality: quality,
              });
            }}
            className="os-snap chrome-btn flex-1 py-2.5 rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-45"
          >
            {saving ? 'Logging...' : quality == null ? 'Select quality to save' : 'Log Sleep ✓'}
          </button>
        </div>
      </div>
    </div>
  );
}
