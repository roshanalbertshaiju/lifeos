import { useEffect, useId, useState } from 'react';
import { Minus, Moon, Sun } from 'lucide-react';
import {
  addDays,
  calculateSleepMinutes,
  formatMinutesAsHm,
  formatWaterVolume,
  isBedtimeWindow,
  parseWallClockUtcToLocal,
} from '@daily-os/shared/domain';
import type { ActiveSleepDto, DailyLogDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface VitalsStripProps {
  date: string;
  isViewingToday: boolean;
  dayResetHour: number;
  dailyLog: DailyLogDto;
  activeSleep: ActiveSleepDto | null;
  latestBodyweightKg: number | null;
  weightUnit: 'kg' | 'lb';
  waterTargetMl: number;
  screenTimeSource: 'manual' | 'telemetry';
  onPatchDailyLog: (patch: Record<string, unknown>) => void;
  onOpenGoingToSleep: (editing?: boolean) => void;
  onOpenWakeCheckin: () => void;
  onCancelSleep: () => void;
}

function formatClock(iso: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function toInputTime(iso: string | null, fallback: string): string {
  const formatted = formatClock(iso);
  return formatted === '--:--' ? fallback : formatted;
}

function buildSleepWindowIso(date: string, bedTime: string, wakeTime: string): { sleepStart: string; sleepEnd: string } | null {
  const [bh, bm] = bedTime.split(':').map(Number);
  const [wh, wm] = wakeTime.split(':').map(Number);
  if (bh == null || bm == null || wh == null || wm == null || Number.isNaN(bh) || Number.isNaN(wh)) {
    return null;
  }
  const bedDate = bh >= 12 ? addDays(date, -1) : date;
  const start = new Date(`${bedDate}T${String(bh).padStart(2, '0')}:${String(bm).padStart(2, '0')}:00.000Z`);
  let end = new Date(`${date}T${String(wh).padStart(2, '0')}:${String(wm).padStart(2, '0')}:00.000Z`);
  if (end.getTime() <= start.getTime()) {
    end = new Date(end.getTime() + 24 * 60 * 60_000);
  }
  return { sleepStart: start.toISOString(), sleepEnd: end.toISOString() };
}

const HYDRATION_DROP_PATH =
  'M 32 17.5 C 32 17.5 22.5 28.5 22.5 35.8 C 22.5 41.2 26.75 45.5 32 45.5 C 37.25 45.5 41.5 41.2 41.5 35.8 C 41.5 28.5 32 17.5 32 17.5 Z';
const HYDRATION_RING_RADIUS = 27;
const HYDRATION_RING_CIRCUMFERENCE = 2 * Math.PI * HYDRATION_RING_RADIUS;

function HydrationRingGauge({ ratio, onQuickAdd }: { ratio: number; onQuickAdd: () => void }) {
  const clipId = useId();
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = HYDRATION_RING_CIRCUMFERENCE * (1 - clamped);
  const liquidHeight = 28 * clamped;
  const liquidY = 45.5 - liquidHeight;

  return (
    <button
      type="button"
      onClick={onQuickAdd}
      title="Tap to add 250 ml"
      aria-label="Add 250 ml water"
      className="os-snap relative shrink-0 w-[52px] h-[52px] rounded-full flex items-center justify-center cursor-pointer group"
      style={{
        background: 'var(--os-well-bg)',
        boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.55)',
      }}
    >
      <svg
        viewBox="0 0 64 64"
        className="w-full h-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clipId}>
            <path d={HYDRATION_DROP_PATH} />
          </clipPath>
        </defs>

        {/* Outer recessed circular track */}
        <circle
          cx="32"
          cy="32"
          r={HYDRATION_RING_RADIUS}
          fill="none"
          stroke="var(--os-border-strong)"
          strokeOpacity="0.45"
          strokeWidth="4"
        />

        {/* Animated clockwise hydration progress arc */}
        <circle
          cx="32"
          cy="32"
          r={HYDRATION_RING_RADIUS}
          fill="none"
          stroke="var(--os-signal)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={HYDRATION_RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 32 32)"
          style={{
            transition: 'stroke-dashoffset 420ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter:
              clamped > 0
                ? `drop-shadow(0 0 ${clamped >= 1 ? 6 : 4}px rgba(255, 255, 255, ${clamped >= 1 ? 0.42 : 0.22}))`
                : 'none',
          }}
        />

        {/* Water drop interior fill rising with hydration ratio */}
        <g clipPath={`url(#${clipId})`}>
          <rect
            x="20"
            y={liquidY}
            width="24"
            height={liquidHeight + 2}
            fill="var(--os-signal)"
            fillOpacity={clamped >= 1 ? 0.92 : 0.72}
            style={{ transition: 'y 420ms cubic-bezier(0.22, 1, 0.36, 1), height 420ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </g>

        {/* Crisp water drop silhouette */}
        <path
          d={HYDRATION_DROP_PATH}
          fill="none"
          stroke={clamped >= 1 ? 'var(--os-signal)' : 'var(--os-ink-secondary)'}
          strokeWidth="1.65"
          strokeLinejoin="round"
        />

        {/* Delicate specular glint on left belly of the drop */}
        <path
          d="M 26.5 35.4 C 26.5 38.2 28.0 40.3 30.0 41.2"
          fill="none"
          stroke="var(--os-canvas)"
          strokeOpacity={clamped > 0.35 ? 0.45 : 0.0}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

export function VitalsStrip({
  date,
  isViewingToday,
  dayResetHour,
  dailyLog,
  activeSleep,
  latestBodyweightKg,
  weightUnit,
  waterTargetMl,
  screenTimeSource,
  onPatchDailyLog,
  onOpenGoingToSleep,
  onOpenWakeCheckin,
  onCancelSleep,
}: VitalsStripProps) {
  const [phoneInput, setPhoneInput] = useState(
    dailyLog.phoneMinsManual != null ? String(dailyLog.phoneMinsManual) : '',
  );
  const [bwInput, setBwInput] = useState(
    dailyLog.bodyweightKg != null ? String(dailyLog.bodyweightKg) : '',
  );
  const [editingSleep, setEditingSleep] = useState(false);
  const [bedDraft, setBedDraft] = useState(() => toInputTime(dailyLog.sleepStart, '23:30'));
  const [wakeDraft, setWakeDraft] = useState(() => toInputTime(dailyLog.sleepEnd, '07:00'));

  useEffect(() => {
    setPhoneInput(dailyLog.phoneMinsManual != null ? String(dailyLog.phoneMinsManual) : '');
  }, [dailyLog.phoneMinsManual, date]);

  useEffect(() => {
    setBwInput(dailyLog.bodyweightKg != null ? String(dailyLog.bodyweightKg) : '');
  }, [dailyLog.bodyweightKg, date]);

  useEffect(() => {
    setBedDraft(toInputTime(dailyLog.sleepStart, '23:30'));
    setWakeDraft(toInputTime(dailyLog.sleepEnd, '07:00'));
  }, [dailyLog.sleepStart, dailyLog.sleepEnd, date]);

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

  const commitSleepTimes = (nextBed: string, nextWake: string) => {
    const built = buildSleepWindowIso(date, nextBed, nextWake);
    if (!built) return;
    onPatchDailyLog({
      sleepStart: built.sleepStart,
      sleepEnd: built.sleepEnd,
      sleepQuality: dailyLog.sleepQuality ?? 4,
    });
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

  const showActiveSleep = Boolean(activeSleep && (isViewingToday || activeSleep.date === date));
  const showGoingToSleepCta = isViewingToday && isBedtimeWindow(new Date(), dayResetHour);
  const activeBedLocal = activeSleep ? parseWallClockUtcToLocal(activeSleep.sleepStart) : null;
  const activeElapsedMins = activeBedLocal
    ? Math.floor((Date.now() - activeBedLocal.getTime()) / 60_000)
    : 0;
  const activeElapsedLabel =
    activeElapsedMins >= 1
      ? formatMinutesAsHm(activeElapsedMins)
      : activeElapsedMins < 0
        ? `Starts in ${Math.abs(activeElapsedMins)}m`
        : 'Just started';

  return (
    <div className="grid grid-cols-2 lg:grid-cols-12 gap-3.5">
      {/* Sleep (4 cols desktop, full width mobile) */}
      {showActiveSleep && activeSleep ? (
        <ObsidianTile
          variant="raised"
          className="p-4 col-span-2 lg:col-span-4 flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Moon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-signal)' }} />
              <span
                className="os-mono text-[11px] uppercase tracking-[0.08em] truncate"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                Sleeping · {formatClock(activeSleep.sleepStart)}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onOpenGoingToSleep(true)}
                className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={onCancelSleep}
                className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="os-display os-mono text-[21px] leading-none" style={{ color: 'var(--os-ink)' }}>
                {activeElapsedLabel}
              </div>
              <div className="os-mono text-[10px] mt-1" style={{ color: 'var(--os-ink-dim)' }}>
                For {activeSleep.date}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenWakeCheckin}
              className="os-snap chrome-btn px-3 py-1.5 rounded-[9px] text-[11px] font-semibold cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              <Sun className="w-3.5 h-3.5" />
              <span>I&apos;m Awake</span>
            </button>
          </div>
        </ObsidianTile>
      ) : (
        <ObsidianTile className="p-4 col-span-2 lg:col-span-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="os-mono text-[11px] uppercase tracking-[0.08em] shrink-0"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Sleep
              </span>
              <button
                type="button"
                onClick={() => setEditingSleep((v) => !v)}
                title="Click to edit bedtime & wake time"
                className="os-snap os-mono text-[11px] px-1.5 py-0.5 rounded-md truncate cursor-pointer hover:bg-white/[0.05]"
                style={{
                  color: editingSleep ? 'var(--os-ink)' : 'var(--os-ink-dim)',
                  border: editingSleep ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                }}
              >
                {formatClock(dailyLog.sleepStart)} → {formatClock(dailyLog.sleepEnd)}
              </button>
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

          {editingSleep ? (
            <div className="flex items-center gap-1.5">
              <label className="flex-1 well well-interactive px-2 py-1 flex items-center justify-between gap-1">
                <span className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                  Bed
                </span>
                <input
                  type="time"
                  value={bedDraft}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBedDraft(v);
                    if (v) commitSleepTimes(v, wakeDraft);
                  }}
                  aria-label="Bedtime"
                  className="os-mono text-xs bg-transparent focus:outline-none w-[72px]"
                  style={{ color: 'var(--os-ink)' }}
                />
              </label>
              <label className="flex-1 well well-interactive px-2 py-1 flex items-center justify-between gap-1">
                <span className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                  Wake
                </span>
                <input
                  type="time"
                  value={wakeDraft}
                  onChange={(e) => {
                    const v = e.target.value;
                    setWakeDraft(v);
                    if (v) commitSleepTimes(bedDraft, v);
                  }}
                  aria-label="Wake time"
                  className="os-mono text-xs bg-transparent focus:outline-none w-[72px]"
                  style={{ color: 'var(--os-ink)' }}
                />
              </label>
              <button
                type="button"
                onClick={() => setEditingSleep(false)}
                className="os-snap os-mono text-[11px] px-2 py-1.5 well well-interactive cursor-pointer shrink-0"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                OK
              </button>
            </div>
          ) : (
            <div className="flex items-end justify-between gap-2">
              <div className="os-display os-mono text-[23px] leading-none" style={{ color: 'var(--os-ink)' }}>
                {formatMinutesAsHm(sleepMins)}
              </div>
              {showGoingToSleepCta ? (
                <button
                  type="button"
                  onClick={() => onOpenGoingToSleep(false)}
                  className="os-snap os-mono text-[11px] px-2.5 py-1.5 well well-interactive cursor-pointer flex items-center gap-1.5"
                  style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Going to Sleep</span>
                </button>
              ) : (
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
              )}
            </div>
          )}
        </ObsidianTile>
      )}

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

      {/* Water & Hydration (3 cols desktop, 1 col mobile) */}
      {(() => {
        const waterMl = dailyLog.waterMl ?? 0;
        const target = waterTargetMl > 0 ? waterTargetMl : 2500;
        const ratio = Math.min(1, waterMl / target);
        const pct = Math.round(ratio * 100);
        const adjustWater = (delta: number) => {
          const next = Math.max(0, Math.min(20000, waterMl + delta));
          onPatchDailyLog({ waterMl: next });
        };

        return (
          <ObsidianTile className="p-3.5 sm:p-4 col-span-1 lg:col-span-3 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-1">
              <span
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Water
              </span>
              <span
                className="os-mono text-[10.5px]"
                style={{ color: pct >= 100 ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}
              >
                {pct}%
              </span>
            </div>

            <div className="flex items-center gap-3">
              <HydrationRingGauge ratio={ratio} onQuickAdd={() => adjustWater(250)} />

              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <div className="flex items-baseline gap-1 min-w-0">
                  <span
                    className="os-display os-mono text-[15px] leading-none truncate"
                    style={{ color: 'var(--os-ink)' }}
                  >
                    {formatWaterVolume(waterMl)}
                  </span>
                  <span
                    className="os-mono text-[10px] shrink-0"
                    style={{ color: 'var(--os-ink-dim)' }}
                  >
                    / {formatWaterVolume(target)}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  {waterMl > 0 && (
                    <button
                      type="button"
                      onClick={() => adjustWater(-250)}
                      aria-label="Subtract 250 ml water"
                      title="-250 ml"
                      className="os-snap p-1 well well-interactive cursor-pointer shrink-0"
                      style={{ color: 'var(--os-ink-dim)' }}
                    >
                      <Minus className="w-2.5 h-2.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => adjustWater(250)}
                    className="os-snap os-mono text-[10.5px] flex-1 py-1 well well-interactive cursor-pointer text-center"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    +250
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustWater(500)}
                    className="os-snap os-mono text-[10.5px] flex-1 py-1 well well-interactive cursor-pointer text-center"
                    style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
                  >
                    +500
                  </button>
                </div>
              </div>
            </div>
          </ObsidianTile>
        );
      })()}

      {/* Bodyweight (2 cols desktop, full width mobile) */}
      <ObsidianTile className="p-4 col-span-2 lg:col-span-2 flex lg:flex-col items-center lg:items-stretch justify-between gap-3">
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
