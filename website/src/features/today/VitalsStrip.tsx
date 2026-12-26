import { useEffect, useId, useState } from 'react';
import { Moon, Plus, Sun } from 'lucide-react';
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
const WATER_BLUE = '#38BDF8';
const WATER_BLUE_DEEP = '#0EA5E9';
const WATER_BLUE_LIGHT = '#7DD3FC';

function HydrationRingGauge({ ratio, sizeClass = 'w-[52px] h-[52px]' }: { ratio: number; sizeClass?: string }) {
  const clipId = useId();
  const gradId = useId();
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = HYDRATION_RING_CIRCUMFERENCE * (1 - clamped);
  const liquidHeight = 28 * clamped;
  const liquidY = 45.5 - liquidHeight;

  return (
    <div
      className={`relative shrink-0 ${sizeClass} rounded-full flex items-center justify-center`}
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
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={WATER_BLUE_LIGHT} />
            <stop offset="55%" stopColor={WATER_BLUE} />
            <stop offset="100%" stopColor={WATER_BLUE_DEEP} />
          </linearGradient>
        </defs>

        {/* Outer recessed circular track */}
        <circle
          cx="32"
          cy="32"
          r={HYDRATION_RING_RADIUS}
          fill="none"
          stroke="rgba(56, 189, 248, 0.16)"
          strokeWidth="4"
        />

        {/* Animated clockwise blue hydration progress arc */}
        <circle
          cx="32"
          cy="32"
          r={HYDRATION_RING_RADIUS}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={HYDRATION_RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 32 32)"
          style={{
            transition: 'stroke-dashoffset 420ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter:
              clamped > 0
                ? `drop-shadow(0 0 ${clamped >= 1 ? 7 : 4}px rgba(56, 189, 248, ${clamped >= 1 ? 0.58 : 0.36}))`
                : 'none',
          }}
        />

        {/* Blue water drop interior fill rising with hydration ratio */}
        <g clipPath={`url(#${clipId})`}>
          <rect
            x="20"
            y={liquidY}
            width="24"
            height={liquidHeight + 2}
            fill={`url(#${gradId})`}
            fillOpacity={clamped >= 1 ? 0.96 : 0.85}
            style={{ transition: 'y 420ms cubic-bezier(0.22, 1, 0.36, 1), height 420ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </g>

        {/* Crisp hydro-blue water drop silhouette */}
        <path
          d={HYDRATION_DROP_PATH}
          fill="none"
          stroke={clamped > 0 ? WATER_BLUE_LIGHT : 'rgba(56, 189, 248, 0.55)'}
          strokeWidth="1.65"
          strokeLinejoin="round"
        />

        {/* Specular highlight on left belly of the drop */}
        <path
          d="M 26.5 35.4 C 26.5 38.2 28.0 40.3 30.0 41.2"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={clamped > 0.3 ? 0.55 : 0.18}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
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
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [waterAmountInput, setWaterAmountInput] = useState('');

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

      {/* Water & Hydration (3 cols desktop, 1 col mobile — opens modal with backdrop overlay) */}
      {(() => {
        const waterMl = dailyLog.waterMl ?? 0;
        const target = waterTargetMl > 0 ? waterTargetMl : 2500;
        const ratio = Math.min(1, waterMl / target);
        const pct = Math.round(ratio * 100);

        const commitWater = (mode: 'add' | 'set') => {
          const parsed = Number.parseInt(waterAmountInput.trim(), 10);
          if (Number.isNaN(parsed) || parsed < 0) return;
          if (mode === 'add' && parsed === 0) return;
          const next =
            mode === 'add'
              ? Math.max(0, Math.min(20000, waterMl + parsed))
              : Math.max(0, Math.min(20000, parsed));
          onPatchDailyLog({ waterMl: next });
          setWaterAmountInput('');
          setWaterModalOpen(false);
        };

        return (
          <>
            <ObsidianTile className="p-3.5 sm:p-4 col-span-1 lg:col-span-3 flex flex-col justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setWaterAmountInput('');
                  setWaterModalOpen(true);
                }}
                aria-label="Open water logger"
                className="w-full text-left flex flex-col gap-2.5 cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span
                    className="os-mono text-[11px] uppercase tracking-[0.08em]"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    Water
                  </span>
                  <span className="os-mono text-[10.5px]" style={{ color: WATER_BLUE }}>
                    {pct}%
                  </span>
                </div>

                <div className="flex items-center gap-3 w-full">
                  <HydrationRingGauge ratio={ratio} />

                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="os-display os-mono text-[17px] leading-none truncate" style={{ color: 'var(--os-ink)' }}>
                      {formatWaterVolume(waterMl)}
                    </div>
                    <div className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                      of {formatWaterVolume(target)}
                    </div>
                  </div>
                </div>
              </button>
            </ObsidianTile>

            {waterModalOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center p-4"
                style={{
                  background: 'rgba(4, 4, 6, 0.84)',
                  backdropFilter: 'blur(6px)',
                }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) setWaterModalOpen(false);
                }}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Log Water"
                  className="obsidian-tile obsidian-tile-raised w-full max-w-sm p-6 space-y-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p
                        className="os-mono text-[11px] uppercase tracking-[0.09em]"
                        style={{ color: WATER_BLUE }}
                      >
                        Hydration · {pct}%
                      </p>
                      <h2 className="os-display text-lg mt-0.5" style={{ color: 'var(--os-ink)' }}>
                        Log Water
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWaterModalOpen(false)}
                      className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer os-mono"
                      style={{ color: 'var(--os-ink-muted)' }}
                    >
                      Close
                    </button>
                  </div>

                  {/* Hero Circular Blue Ring + Current Total */}
                  <div className="well p-4 flex items-center gap-4">
                    <HydrationRingGauge ratio={ratio} sizeClass="w-[76px] h-[76px]" />
                    <div className="min-w-0 space-y-1">
                      <div className="os-mono text-2xl font-semibold leading-none" style={{ color: 'var(--os-ink)' }}>
                        {formatWaterVolume(waterMl)}
                      </div>
                      <div className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                        Daily goal: {formatWaterVolume(target)}
                      </div>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitWater('add');
                    }}
                    className="space-y-3.5"
                  >
                    <div className="space-y-1.5">
                      <label
                        className="block os-mono text-[10px] uppercase tracking-[0.09em]"
                        style={{ color: 'var(--os-ink-dim)' }}
                      >
                        Amount (ml)
                      </label>
                      <div
                        className="well well-interactive px-3.5 py-2.5 flex items-baseline justify-between gap-2 cursor-text"
                        style={{ borderColor: 'rgba(56, 189, 248, 0.3)' }}
                      >
                        <input
                          type="number"
                          min={0}
                          max={20000}
                          autoFocus
                          value={waterAmountInput}
                          onChange={(e) => setWaterAmountInput(e.target.value)}
                          placeholder="300"
                          aria-label="Custom water amount in ml"
                          className="os-mono text-xl font-semibold w-full min-w-0 bg-transparent focus:outline-none"
                          style={{ color: 'var(--os-ink)' }}
                        />
                        <span className="os-mono text-xs shrink-0" style={{ color: 'var(--os-ink-dim)' }}>
                          ml
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!waterAmountInput.trim() || Number.parseInt(waterAmountInput.trim(), 10) < 0}
                        onClick={() => commitWater('set')}
                        title="Replace today's total with this amount"
                        className="os-snap os-mono text-xs px-4 py-2.5 well well-interactive cursor-pointer disabled:opacity-40"
                        style={{ color: 'var(--os-ink-secondary)' }}
                      >
                        Set Total
                      </button>
                      <button
                        type="submit"
                        disabled={!waterAmountInput.trim() || Number.parseInt(waterAmountInput.trim(), 10) <= 0}
                        className="os-snap os-mono text-xs font-semibold flex-1 py-2.5 rounded-[10px] cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40"
                        style={{
                          background: `linear-gradient(180deg, ${WATER_BLUE}, ${WATER_BLUE_DEEP})`,
                          color: '#06131C',
                          boxShadow: '0 6px 18px -6px rgba(56, 189, 248, 0.6)',
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Water</span>
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </>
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
