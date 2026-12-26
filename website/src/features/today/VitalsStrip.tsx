import { useEffect, useState } from 'react';
import { Check, Moon, RotateCcw, Sun } from 'lucide-react';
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
import { HydrationRingGauge, WATER_BLUE, WaterModal } from './WaterModal';

const LAST_CUP_KEY = 'daily-os-last-water-cup-ml';

function getSavedQuickCupMl(): number {
  try {
    const raw = Number(localStorage.getItem(LAST_CUP_KEY));
    if (Number.isFinite(raw) && raw >= 50 && raw <= 1500) return Math.round(raw);
  } catch {
    // ignore storage errors
  }
  return 250;
}

function formatCompactHm(mins: number | null | undefined): string {
  if (mins == null || mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

interface VitalsStripProps {
  date: string;
  isViewingToday: boolean;
  dayResetHour: number;
  dailyLog: DailyLogDto;
  activeSleep: ActiveSleepDto | null;
  latestBodyweightKg: number | null;
  bodyweight7dAvg?: number | null;
  todayFocusMins?: number;
  sleepTrend?: { avg3dHours: number | null; bedtimeDriftMins: number | null } | null;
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

export function VitalsStrip({
  date,
  isViewingToday,
  dayResetHour,
  dailyLog,
  activeSleep,
  latestBodyweightKg,
  bodyweight7dAvg = null,
  todayFocusMins = 0,
  sleepTrend = null,
  weightUnit,
  waterTargetMl,
  screenTimeSource,
  onPatchDailyLog,
  onOpenGoingToSleep,
  onOpenWakeCheckin,
  onCancelSleep,
}: VitalsStripProps) {
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneHrsDraft, setPhoneHrsDraft] = useState('0');
  const [phoneMinsDraft, setPhoneMinsDraft] = useState('0');
  const [bwInput, setBwInput] = useState(
    dailyLog.bodyweightKg != null ? String(dailyLog.bodyweightKg) : '',
  );
  const [editingBw, setEditingBw] = useState(false);
  const [editingSleep, setEditingSleep] = useState(false);
  const [bedDraft, setBedDraft] = useState(() => toInputTime(dailyLog.sleepStart, '23:30'));
  const [wakeDraft, setWakeDraft] = useState(() => toInputTime(dailyLog.sleepEnd, '07:00'));
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [quickCupMl, setQuickCupMl] = useState<number>(getSavedQuickCupMl);

  useEffect(() => {
    const total = dailyLog.phoneMinsManual ?? 0;
    setPhoneHrsDraft(String(Math.floor(total / 60)));
    setPhoneMinsDraft(String(total % 60));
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

  const commitPhoneHm = (hrsRaw: string, minsRaw: string) => {
    const h = Math.max(0, Math.min(24, Number.parseInt(hrsRaw || '0', 10) || 0));
    const m = Math.max(0, Math.min(59, Number.parseInt(minsRaw || '0', 10) || 0));
    const total = Math.min(1440, h * 60 + m);
    onPatchDailyLog({ phoneMinsManual: total });
    setEditingPhone(false);
  };

  const nudgePhone = (deltaMins: number) => {
    const cur = dailyLog.phoneMinsManual ?? 0;
    const next = Math.max(0, Math.min(1440, cur + deltaMins));
    onPatchDailyLog({ phoneMinsManual: next });
  };

  const commitBodyweight = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) {
      onPatchDailyLog({ bodyweightKg: null });
      setEditingBw(false);
      return;
    }
    const num = Number.parseFloat(trimmed);
    if (!Number.isNaN(num) && num >= 20 && num <= 350) {
      onPatchDailyLog({ bodyweightKg: Math.round(num * 10) / 10 });
    }
    setEditingBw(false);
  };

  const handleSaveWaterFromModal = (nextMl: number) => {
    const prevMl = dailyLog.waterMl ?? 0;
    const delta = nextMl - prevMl;
    if (delta >= 50 && delta <= 1500) {
      setQuickCupMl(delta);
      try {
        localStorage.setItem(LAST_CUP_KEY, String(delta));
      } catch {
        // ignore storage errors
      }
    }
    onPatchDailyLog({ waterMl: nextMl });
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
              <div>
                <div className="os-display os-mono text-[23px] leading-none" style={{ color: 'var(--os-ink)' }}>
                  {formatMinutesAsHm(sleepMins)}
                </div>
                {sleepTrend &&
                  ((sleepTrend.avg3dHours != null && sleepTrend.avg3dHours < 6.0) ||
                    (sleepTrend.bedtimeDriftMins != null && sleepTrend.bedtimeDriftMins >= 60)) && (
                    <div className="os-mono text-[10px] mt-1" style={{ color: 'var(--os-ink-muted)' }}>
                      {sleepTrend.avg3dHours != null && sleepTrend.avg3dHours < 6.0
                        ? `3d avg ${sleepTrend.avg3dHours}h`
                        : `drift ±${sleepTrend.bedtimeDriftMins}m`}
                    </div>
                  )}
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

      {/* Phone Screen Time — Zero-Math h/m display + 1-tap presets + Focus balance (3 cols desktop) */}
      {(() => {
        const phoneMins = dailyLog.phoneMinsManual ?? 0;
        const totalBattle = todayFocusMins + phoneMins;
        const focusSharePct = totalBattle > 0 ? Math.round((todayFocusMins / totalBattle) * 100) : 0;

        return (
          <ObsidianTile className="p-3.5 sm:p-4 col-span-1 lg:col-span-3 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-1">
              <span
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Phone
              </span>
              {phoneMins > 0 ? (
                <button
                  type="button"
                  onClick={() => onPatchDailyLog({ phoneMinsManual: 0 })}
                  title="Reset phone screen time"
                  className="os-snap p-0.5 rounded hover:bg-white/[0.06] cursor-pointer"
                  style={{ color: 'var(--os-ink-dim)' }}
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              ) : (
                <span className="os-mono text-[10px] capitalize" style={{ color: 'var(--os-ink-dim)' }}>
                  {screenTimeSource}
                </span>
              )}
            </div>

            {editingPhone ? (
              <div className="flex items-center gap-1">
                <label className="flex-1 well well-interactive px-2 py-1 flex items-baseline gap-1">
                  <input
                    type="number"
                    min={0}
                    max={24}
                    value={phoneHrsDraft}
                    onChange={(e) => setPhoneHrsDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitPhoneHm(phoneHrsDraft, phoneMinsDraft);
                      if (e.key === 'Escape') setEditingPhone(false);
                    }}
                    aria-label="Phone hours"
                    className="os-mono text-sm w-full bg-transparent focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                    autoFocus
                  />
                  <span className="os-mono text-[10px]" style={{ color: 'var(--os-ink-dim)' }}>
                    h
                  </span>
                </label>
                <label className="flex-1 well well-interactive px-2 py-1 flex items-baseline gap-1">
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={phoneMinsDraft}
                    onChange={(e) => setPhoneMinsDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitPhoneHm(phoneHrsDraft, phoneMinsDraft);
                      if (e.key === 'Escape') setEditingPhone(false);
                    }}
                    aria-label="Phone minutes"
                    className="os-mono text-sm w-full bg-transparent focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                  <span className="os-mono text-[10px]" style={{ color: 'var(--os-ink-dim)' }}>
                    m
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => commitPhoneHm(phoneHrsDraft, phoneMinsDraft)}
                  className="os-snap os-mono text-[10.5px] px-2 py-1.5 well well-interactive cursor-pointer shrink-0"
                  style={{ color: 'var(--os-ink)' }}
                >
                  OK
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setEditingPhone(true)}
                  title="Tap to edit hours & minutes"
                  className="os-display os-mono text-[20px] leading-none text-left cursor-pointer hover:opacity-80"
                  style={{ color: phoneMins > 0 ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}
                >
                  {formatCompactHm(phoneMins)}
                </button>

                <div className="flex items-center gap-1">
                  {(
                    [
                      [15, '+15m'],
                      [30, '+30m'],
                      [60, '+1h'],
                    ] as const
                  ).map(([mins, label]) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => nudgePhone(mins)}
                      className="os-snap flex-1 os-mono text-[10px] py-1 well well-interactive cursor-pointer text-center"
                      style={{ color: 'var(--os-ink-secondary)' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Subtle Focus vs. Phone Balance Hairline */}
            {totalBattle > 0 && (
              <div
                className="h-1 w-full progress-track overflow-hidden flex"
                title={`Focus ${formatCompactHm(todayFocusMins)} vs Phone ${formatCompactHm(phoneMins)}`}
              >
                <div
                  className="h-full transition-all duration-300"
                  style={{ width: `${focusSharePct}%`, background: 'var(--os-signal)' }}
                />
              </div>
            )}
          </ObsidianTile>
        );
      })()}

      {/* Water & Hydration (3 cols desktop, 1 col mobile — 1-tap quick-pour + artisanal WaterModal) */}
      {(() => {
        const waterMl = dailyLog.waterMl ?? 0;
        const target = waterTargetMl > 0 ? waterTargetMl : 2500;
        const ratio = Math.min(1, waterMl / target);
        const pct = Math.round(ratio * 100);

        return (
          <>
            <ObsidianTile className="p-3.5 sm:p-4 col-span-1 lg:col-span-3 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-1 w-full">
                <button
                  type="button"
                  onClick={() => setWaterModalOpen(true)}
                  className="os-mono text-[11px] uppercase tracking-[0.08em] cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--os-ink-muted)' }}
                >
                  Water · <span style={{ color: WATER_BLUE }}>{pct}%</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPatchDailyLog({ waterMl: Math.min(20000, waterMl + quickCupMl) });
                  }}
                  title={`Quick-add ${quickCupMl}ml (1 tap)`}
                  className="os-snap os-mono text-[10.5px] px-2 py-0.5 rounded-md well well-interactive cursor-pointer shrink-0 font-medium"
                  style={{ color: WATER_BLUE, borderColor: 'rgba(56, 189, 248, 0.25)' }}
                >
                  +{quickCupMl}ml
                </button>
              </div>

              <button
                type="button"
                onClick={() => setWaterModalOpen(true)}
                aria-label="Open water logger"
                className="w-full text-left flex items-center gap-3 cursor-pointer group"
              >
                <HydrationRingGauge ratio={ratio} />

                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="os-display os-mono text-[17px] leading-none truncate" style={{ color: 'var(--os-ink)' }}>
                    {formatWaterVolume(waterMl)}
                  </div>
                  <div className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                    of {formatWaterVolume(target)}
                  </div>
                </div>
              </button>
            </ObsidianTile>

            <WaterModal
              open={waterModalOpen}
              waterMl={waterMl}
              targetMl={target}
              onClose={() => setWaterModalOpen(false)}
              onSaveWaterMl={handleSaveWaterFromModal}
            />
          </>
        );
      })()}

      {/* Bodyweight — 1-Tap Smart Anchor to Last Weight + 7D Avg Delta (2 cols desktop) */}
      {(() => {
        const loggedToday = dailyLog.bodyweightKg != null;
        const anchor = dailyLog.bodyweightKg ?? latestBodyweightKg;
        const delta7d =
          loggedToday && bodyweight7dAvg != null
            ? Math.round((dailyLog.bodyweightKg! - bodyweight7dAvg) * 10) / 10
            : null;

        return (
          <ObsidianTile className="p-3.5 sm:p-4 col-span-2 lg:col-span-2 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-1">
              <span
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Weight
              </span>
              {delta7d != null && (
                <span
                  className="os-mono text-[10px]"
                  style={{ color: 'var(--os-ink-dim)' }}
                  title={`7-day rolling avg: ${bodyweight7dAvg} ${weightUnit}`}
                >
                  {delta7d > 0 ? `+${delta7d}` : delta7d === 0 ? '±0' : delta7d} 7d
                </span>
              )}
            </div>

            {editingBw || anchor == null ? (
              <label className="well well-interactive px-2.5 py-1.5 flex items-baseline justify-between gap-1 cursor-text">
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
                  autoFocus={editingBw}
                  className="os-display os-mono text-[19px] leading-none w-full min-w-0 bg-transparent focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
                <span className="os-mono text-[10.5px] shrink-0" style={{ color: 'var(--os-ink-dim)' }}>
                  {weightUnit}
                </span>
              </label>
            ) : loggedToday ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setBwInput(String(dailyLog.bodyweightKg));
                    setEditingBw(true);
                  }}
                  title="Tap to edit today's weight"
                  className="os-display os-mono text-[20px] leading-none text-left cursor-pointer hover:opacity-80 flex items-baseline gap-1"
                  style={{ color: 'var(--os-ink)' }}
                >
                  <span>{dailyLog.bodyweightKg}</span>
                  <span className="text-[11px] font-normal" style={{ color: 'var(--os-ink-dim)' }}>
                    {weightUnit}
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onPatchDailyLog({
                        bodyweightKg: Math.round((dailyLog.bodyweightKg! - 0.1) * 10) / 10,
                      })
                    }
                    className="os-snap flex-1 os-mono text-[10px] py-0.5 well well-interactive cursor-pointer text-center"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    -0.1
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onPatchDailyLog({
                        bodyweightKg: Math.round((dailyLog.bodyweightKg! + 0.1) * 10) / 10,
                      })
                    }
                    className="os-snap flex-1 os-mono text-[10px] py-0.5 well well-interactive cursor-pointer text-center"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    +0.1
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => onPatchDailyLog({ bodyweightKg: anchor })}
                  title="1-tap confirm same weight as last log"
                  className="os-snap w-full well well-interactive px-2 py-1.5 flex items-center justify-between gap-1 cursor-pointer"
                  style={{ borderColor: 'var(--os-border-strong)' }}
                >
                  <span className="os-mono text-[15px] font-semibold" style={{ color: 'var(--os-ink)' }}>
                    {anchor}
                  </span>
                  <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-signal)' }} />
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onPatchDailyLog({ bodyweightKg: Math.round((anchor - 0.1) * 10) / 10 })
                    }
                    className="os-snap flex-1 os-mono text-[10px] py-0.5 well well-interactive cursor-pointer text-center"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    -0.1
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onPatchDailyLog({ bodyweightKg: Math.round((anchor + 0.1) * 10) / 10 })
                    }
                    className="os-snap flex-1 os-mono text-[10px] py-0.5 well well-interactive cursor-pointer text-center"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    +0.1
                  </button>
                </div>
              </div>
            )}
          </ObsidianTile>
        );
      })()}
    </div>
  );
}
