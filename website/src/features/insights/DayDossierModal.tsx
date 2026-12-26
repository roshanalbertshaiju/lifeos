import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Dumbbell,
  Flame,
  Lock,
  Moon,
  Pencil,
  Sparkles,
  X,
} from 'lucide-react';
import {
  addDays,
  formatMinutesAsHm,
  formatWaterVolume,
  type DayTier,
} from '@daily-os/shared/domain';
import { api, type DayDossierPayloadDto, type HabitWithLogDto } from '@/lib/api';
import { WATER_BLUE } from '@/features/today/WaterModal';

interface DayDossierModalProps {
  date: string | null;
  onClose: () => void;
  onChangeDate: (date: string) => void;
  initialGraceEdit?: boolean;
}

function formatLongDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatClock(iso: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function tierLabel(tier: DayTier): string {
  if (tier === 'full_sweep') return 'Full Sweep';
  if (tier === 'strong') return 'Strong Day';
  if (tier === 'showed_up') return 'Showed Up';
  return 'Quiet Day';
}

function ScoreRing({ score, tier }: { score: number; tier: DayTier }) {
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.max(0, Math.min(100, score)) / 100);
  const strokeColor =
    tier === 'full_sweep'
      ? '#FFFFFF'
      : tier === 'strong'
        ? '#E2E2E9'
        : tier === 'showed_up'
          ? '#A2A2B0'
          : 'rgba(255,255,255,0.12)';

  return (
    <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
      <svg viewBox="0 0 60 60" className="w-full h-full">
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke="var(--os-border)"
          strokeWidth="3.5"
        />
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 30 30)"
          style={{
            transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter:
              tier === 'full_sweep'
                ? 'drop-shadow(0 0 6px rgba(255,255,255,0.45))'
                : undefined,
          }}
        />
      </svg>
      <span className="absolute os-mono text-xs font-semibold" style={{ color: 'var(--os-ink)' }}>
        {score}%
      </span>
    </div>
  );
}

export function DayDossierModal({
  date,
  onClose,
  onChangeDate,
  initialGraceEdit = false,
}: DayDossierModalProps) {
  const queryClient = useQueryClient();
  const [graceEditing, setGraceEditing] = useState(initialGraceEdit);
  const [winDraft, setWinDraft] = useState('');
  const [blockerDraft, setBlockerDraft] = useState('');
  const [nextDraft, setNextDraft] = useState('');
  const [bedDraft, setBedDraft] = useState('23:30');
  const [wakeDraft, setWakeDraft] = useState('07:00');
  const [savedFlash, setSavedFlash] = useState(false);

  const dossierQuery = useQuery({
    queryKey: ['day-dossier', date],
    queryFn: () => api.getDayDossier(date!),
    enabled: Boolean(date),
  });

  useEffect(() => {
    setGraceEditing(Boolean(initialGraceEdit && dossierQuery.data?.canGraceEdit));
  }, [date, initialGraceEdit, dossierQuery.data?.canGraceEdit]);

  useEffect(() => {
    const d = dossierQuery.data;
    if (!d) return;
    setWinDraft(d.dailyLog.reflectionWin || '');
    setBlockerDraft(d.dailyLog.reflectionBlocker || '');
    setNextDraft(d.dailyLog.reflectionNext || '');
    const bed = formatClock(d.dailyLog.sleepStart);
    const wake = formatClock(d.dailyLog.sleepEnd);
    setBedDraft(bed === '--:--' ? '23:30' : bed);
    setWakeDraft(wake === '--:--' ? '07:00' : wake);
  }, [dossierQuery.data]);

  useEffect(() => {
    if (!date) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [date, onClose]);

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['day-dossier', date] }),
      queryClient.invalidateQueries({ queryKey: ['calendar'] }),
      queryClient.invalidateQueries({ queryKey: ['insights'] }),
      queryClient.invalidateQueries({ queryKey: ['today'] }),
    ]);
  };

  const patchLogMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.upsertDailyLog(date!, patch),
    onSuccess: async () => {
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1500);
      await invalidateAll();
    },
  });

  const habitMutation = useMutation({
    mutationFn: ({
      habitId,
      payload,
    }: {
      habitId: string;
      payload: { date: string; value?: number; completed?: boolean };
    }) => api.logHabit(habitId, payload),
    onSuccess: invalidateAll,
  });

  if (!date || typeof document === 'undefined') return null;

  const data: DayDossierPayloadDto | undefined = dossierQuery.data;
  const canGoNext = data ? date < data.logicalToday : false;
  const isEditing = Boolean(data?.canGraceEdit && graceEditing);

  const handleHabitGraceTap = (h: HabitWithLogDto) => {
    if (!isEditing) return;
    if (h.type === 'binary') {
      const next = !h.log?.completed;
      habitMutation.mutate({
        habitId: h.id,
        payload: { date, completed: next, value: next ? h.targetValue : 0 },
      });
    } else {
      const step = h.targetValue >= 30 ? 15 : 1;
      const current = h.log?.value ?? 0;
      const next = current >= h.targetValue ? 0 : Math.min(h.targetValue * 2, current + step);
      habitMutation.mutate({
        habitId: h.id,
        payload: { date, value: next, completed: next >= h.targetValue },
      });
    }
  };

  const commitSleepGrace = (bed: string, wake: string) => {
    const [bh, bm] = bed.split(':').map(Number);
    const [wh, wm] = wake.split(':').map(Number);
    if (
      bh == null ||
      bm == null ||
      wh == null ||
      wm == null ||
      !Number.isFinite(bh) ||
      !Number.isFinite(bm) ||
      !Number.isFinite(wh) ||
      !Number.isFinite(wm)
    ) {
      return;
    }
    const bedDate = bh >= 12 ? addDays(date, -1) : date;
    const start = new Date(`${bedDate}T${String(bh).padStart(2, '0')}:${String(bm).padStart(2, '0')}:00.000Z`);
    let end = new Date(`${date}T${String(wh).padStart(2, '0')}:${String(wm).padStart(2, '0')}:00.000Z`);
    if (end.getTime() <= start.getTime()) {
      end = new Date(end.getTime() + 24 * 60 * 60_000);
    }
    patchLogMutation.mutate({
      sleepStart: start.toISOString(),
      sleepEnd: end.toISOString(),
      sleepQuality: data?.dailyLog.sleepQuality ?? 4,
    });
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      style={{ background: 'rgba(4, 4, 6, 0.88)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="obsidian-tile obsidian-tile-raised w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--os-border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onChangeDate(addDays(date, -1))}
              aria-label="Previous day"
              className="os-snap p-1.5 well well-interactive cursor-pointer shrink-0"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => canGoNext && onChangeDate(addDays(date, 1))}
              aria-label="Next day"
              className="os-snap p-1.5 well well-interactive cursor-pointer shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="min-w-0 ml-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="os-display text-base sm:text-[17px] truncate" style={{ color: 'var(--os-ink)' }}>
                  {formatLongDate(date)}
                </h2>
                {data && (
                  <span
                    className="os-mono text-[10px] uppercase tracking-[0.08em] px-2 py-0.5 rounded-full well inline-flex items-center gap-1"
                    style={{
                      color: data.canGraceEdit ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      borderColor: data.canGraceEdit ? 'var(--os-border-strong)' : undefined,
                    }}
                  >
                    {data.isToday ? (
                      'Today · Live'
                    ) : data.canGraceEdit ? (
                      'Yesterday · Grace Window'
                    ) : (
                      <>
                        <Lock className="w-2.5 h-2.5" />
                        <span>Sealed</span>
                      </>
                    )}
                  </span>
                )}
              </div>
              {data && (
                <p className="os-mono text-[11px] mt-0.5" style={{ color: 'var(--os-ink-dim)' }}>
                  {tierLabel(data.tier)} · {data.dailyLog.shutdownDone ? 'Shutdown sealed' : 'Shutdown not logged'}
                  {savedFlash ? ' · Saved' : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {data?.canGraceEdit && (
              <button
                type="button"
                onClick={() => setGraceEditing((v) => !v)}
                className={`os-snap os-mono text-[11px] px-3 py-1.5 rounded-[8px] cursor-pointer flex items-center gap-1.5 ${
                  isEditing ? 'chrome-btn font-semibold' : 'well well-interactive'
                }`}
                style={isEditing ? undefined : { color: 'var(--os-ink)' }}
              >
                <Pencil className="w-3 h-3" />
                <span>{isEditing ? 'Done' : 'Grace Edit'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close day dossier"
              className="os-snap p-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {dossierQuery.isLoading || !data ? (
            <div className="space-y-3 py-6">
              <div className="h-20 rounded-xl well animate-pulse" />
              <div className="h-32 rounded-xl well animate-pulse" />
            </div>
          ) : (
            <>
              {/* Score Banner + Key Vitals */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5 p-4 well flex items-center gap-3.5">
                  <ScoreRing score={data.score} tier={data.tier} />
                  <div className="min-w-0 space-y-1">
                    <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                      Daily Signal
                    </div>
                    <div className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
                      {tierLabel(data.tier)}
                    </div>
                    <div className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
                      Top 3: {data.top3.filter((t) => t.status === 'done').length}/{data.top3.length} · Habits:{' '}
                      {data.habits.filter((h) => h.isScheduledToday && h.log?.completed).length}/
                      {data.habits.filter((h) => h.isScheduledToday).length}
                    </div>
                  </div>
                </div>

                {/* Sleep + Water + Focus/Phone + Weight */}
                <div className="sm:col-span-7 grid grid-cols-2 gap-2.5">
                  {/* Sleep */}
                  <div className="p-3 well space-y-1.5">
                    <div className="flex items-center justify-between os-mono text-[10px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-muted)' }}>
                      <span className="flex items-center gap-1">
                        <Moon className="w-3 h-3" />
                        Sleep
                      </span>
                      {isEditing ? (
                        <button
                          type="button"
                          onClick={() => {
                            const cur = data.dailyLog.sleepQuality ?? 0;
                            patchLogMutation.mutate({ sleepQuality: cur >= 5 ? 1 : cur + 1 });
                          }}
                          title="Tap to cycle sleep quality (1-5)"
                          className="os-snap px-1.5 py-0.5 rounded well well-interactive cursor-pointer"
                          style={{ color: 'var(--os-ink-secondary)' }}
                        >
                          ★ {data.dailyLog.sleepQuality ?? '–'}/5
                        </button>
                      ) : (
                        <span>{data.dailyLog.sleepQuality ? `★ ${data.dailyLog.sleepQuality}/5` : '—'}</span>
                      )}
                    </div>
                    <div className="os-display os-mono text-base" style={{ color: 'var(--os-ink)' }}>
                      {formatMinutesAsHm(data.sleepMins)}
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-1 pt-0.5">
                        <input
                          type="time"
                          value={bedDraft}
                          onChange={(e) => {
                            setBedDraft(e.target.value);
                            if (e.target.value) commitSleepGrace(e.target.value, wakeDraft);
                          }}
                          className="os-mono text-[10px] px-1.5 py-0.5 well bg-transparent w-[68px]"
                          style={{ color: 'var(--os-ink)' }}
                        />
                        <span style={{ color: 'var(--os-ink-dim)' }}>→</span>
                        <input
                          type="time"
                          value={wakeDraft}
                          onChange={(e) => {
                            setWakeDraft(e.target.value);
                            if (e.target.value) commitSleepGrace(bedDraft, e.target.value);
                          }}
                          className="os-mono text-[10px] px-1.5 py-0.5 well bg-transparent w-[68px]"
                          style={{ color: 'var(--os-ink)' }}
                        />
                      </div>
                    ) : (
                      <div className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                        {formatClock(data.dailyLog.sleepStart)} → {formatClock(data.dailyLog.sleepEnd)}
                      </div>
                    )}
                  </div>

                  {/* Water */}
                  <div className="p-3 well space-y-1.5">
                    <div className="flex items-center justify-between os-mono text-[10px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-muted)' }}>
                      <span className="flex items-center gap-1">
                        <Droplets className="w-3 h-3" style={{ color: WATER_BLUE }} />
                        Water
                      </span>
                      <span style={{ color: WATER_BLUE }}>
                        {Math.min(
                          100,
                          Math.round(
                            ((data.dailyLog.waterMl ?? 0) / Math.max(1, data.settings.waterTargetMl)) * 100,
                          ),
                        )}
                        %
                      </span>
                    </div>
                    <div className="os-display os-mono text-base" style={{ color: 'var(--os-ink)' }}>
                      {formatWaterVolume(data.dailyLog.waterMl ?? 0)}
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-1 pt-0.5">
                        {[250, 500].map((ml) => (
                          <button
                            key={ml}
                            type="button"
                            onClick={() =>
                              patchLogMutation.mutate({
                                waterMl: Math.min(15000, (data.dailyLog.waterMl ?? 0) + ml),
                              })
                            }
                            className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                            style={{ color: WATER_BLUE }}
                          >
                            +{ml}
                          </button>
                        ))}
                        {(data.dailyLog.waterMl ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => patchLogMutation.mutate({ waterMl: 0 })}
                            className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                            style={{ color: 'var(--os-ink-dim)' }}
                          >
                            0
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                        of {formatWaterVolume(data.settings.waterTargetMl)}
                      </div>
                    )}
                  </div>

                  {/* Focus vs Phone */}
                  <div className="p-3 well space-y-1.5">
                    <div className="flex items-center justify-between os-mono text-[10px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-muted)' }}>
                      <span>Focus / Phone</span>
                    </div>
                    <div className="os-mono text-sm font-semibold" style={{ color: 'var(--os-ink)' }}>
                      {formatMinutesAsHm(data.focusMins)}{' '}
                      <span className="font-normal text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
                        / {data.dailyLog.phoneMinsManual != null ? formatMinutesAsHm(data.dailyLog.phoneMinsManual) : '—'}
                      </span>
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-1 pt-0.5">
                        {[15, 30, 60].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              patchLogMutation.mutate({
                                phoneMinsManual: Math.min(1440, (data.dailyLog.phoneMinsManual ?? 0) + m),
                              })
                            }
                            className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                            style={{ color: 'var(--os-ink-secondary)' }}
                          >
                            +{m === 60 ? '1h' : `${m}m`}
                          </button>
                        ))}
                        {(data.dailyLog.phoneMinsManual ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => patchLogMutation.mutate({ phoneMinsManual: 0 })}
                            className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                            style={{ color: 'var(--os-ink-dim)' }}
                          >
                            0
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="h-1 w-full progress-track overflow-hidden flex">
                        <div
                          className="h-full"
                          style={{
                            width: `${
                              data.focusMins + (data.dailyLog.phoneMinsManual ?? 0) > 0
                                ? Math.round(
                                    (data.focusMins /
                                      (data.focusMins + (data.dailyLog.phoneMinsManual ?? 0))) *
                                      100,
                                  )
                                : 0
                            }%`,
                            background: 'var(--os-signal)',
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Weight */}
                  <div className="p-3 well space-y-1.5">
                    <div className="os-mono text-[10px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-muted)' }}>
                      Weight
                    </div>
                    <div className="os-display os-mono text-base" style={{ color: 'var(--os-ink)' }}>
                      {data.dailyLog.bodyweightKg != null
                        ? `${data.dailyLog.bodyweightKg} ${data.settings.weightUnit}`
                        : '—'}
                    </div>
                    {isEditing && (
                      <div className="flex items-center gap-1 pt-0.5">
                        {([-0.1, 0, 0.1] as const).map((delta) => {
                          const anchor = data.dailyLog.bodyweightKg ?? data.latestBodyweightKg ?? 70;
                          const nextVal = Math.round((anchor + delta) * 10) / 10;
                          return (
                            <button
                              key={delta}
                              type="button"
                              onClick={() => patchLogMutation.mutate({ bodyweightKg: nextVal })}
                              className="os-snap os-mono text-[10px] px-1.5 py-0.5 well well-interactive cursor-pointer"
                              style={{ color: 'var(--os-ink-secondary)' }}
                            >
                              {delta === 0 ? `${anchor}` : delta > 0 ? '+0.1' : '-0.1'}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Execution Receipt: Top 3 + Habits */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="os-mono text-[10.5px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Daily Top 3 ({data.top3.filter((t) => t.status === 'done').length}/{data.top3.length})
                  </div>
                  {data.top3.length === 0 ? (
                    <div className="p-3 well text-[12px]" style={{ color: 'var(--os-ink-dim)' }}>
                      No Top 3 priorities scheduled.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {data.top3.map((t, idx) => {
                        const done = t.status === 'done';
                        return (
                          <div
                            key={t.id}
                            className={`px-3 py-2 flex items-center gap-2.5 ${done ? 'shadow-settled' : 'well'}`}
                          >
                            <span className="os-mono text-[10px]" style={{ color: 'var(--os-ink-dim)' }}>
                              0{idx + 1}
                            </span>
                            <span
                              className="w-4 h-4 rounded flex items-center justify-center shrink-0"
                              style={{
                                background: done ? 'var(--os-inset-active)' : 'var(--os-well-bg)',
                                border: '1px solid var(--os-border-strong)',
                                color: 'var(--os-ink)',
                              }}
                            >
                              {done && <Check className="w-2.5 h-2.5" strokeWidth={2.6} />}
                            </span>
                            <span
                              className={`text-[12.5px] truncate ${done ? 'line-through' : ''}`}
                              style={{ color: done ? 'var(--os-ink-muted)' : 'var(--os-ink)' }}
                            >
                              {t.title}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {data.tasks.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                        Other Tasks ({data.tasks.filter((t) => t.status === 'done').length}/{data.tasks.length})
                      </div>
                      {data.tasks.slice(0, 6).map((t) => (
                        <div key={t.id} className="px-2.5 py-1.5 well flex items-center gap-2 text-[12px]">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{
                              background: t.status === 'done' ? 'var(--os-signal)' : 'var(--os-ink-dim)',
                              opacity: t.status === 'done' ? 0.9 : 0.35,
                            }}
                          />
                          <span
                            className={`truncate ${t.status === 'done' ? 'line-through' : ''}`}
                            style={{ color: t.status === 'done' ? 'var(--os-ink-muted)' : 'var(--os-ink-secondary)' }}
                          >
                            {t.title}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Habits */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="os-mono text-[10.5px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
                      Habit Stacks {isEditing ? '· Tap to toggle' : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {data.habits
                      .filter((h) => h.isScheduledToday || h.log?.completed)
                      .map((h) => {
                        const done = Boolean(h.log?.completed);
                        const Tag = isEditing ? 'button' : 'div';
                        return (
                          <Tag
                            key={h.id}
                            {...(isEditing
                              ? {
                                  type: 'button' as const,
                                  onClick: () => handleHabitGraceTap(h),
                                }
                              : {})}
                            className={`px-2.5 py-1.5 rounded-[8px] flex items-center gap-1.5 text-[12px] ${
                              done ? 'shadow-item' : 'well'
                            } ${isEditing ? 'os-snap cursor-pointer well-interactive' : ''}`}
                            style={{
                              borderColor: done ? 'var(--os-border-strong)' : undefined,
                              color: done ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                            }}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-[4px] flex items-center justify-center shrink-0"
                              style={{
                                background: done ? 'var(--os-inset-active)' : 'var(--os-well-bg)',
                                border: '1px solid var(--os-border-strong)',
                              }}
                            >
                              {done && <Check className="w-2.5 h-2.5" strokeWidth={2.7} />}
                            </span>
                            <span>{h.name}</span>
                            {h.type === 'numeric' && (
                              <span className="os-mono text-[10px]" style={{ color: 'var(--os-ink-dim)' }}>
                                {h.log?.value ?? 0}/{h.targetValue}
                                {h.unit}
                              </span>
                            )}
                          </Tag>
                        );
                      })}
                  </div>
                </div>
              </div>

              {/* Workouts & PRs */}
              {data.workouts.length > 0 && (
                <div className="space-y-2">
                  <div className="os-mono text-[10.5px] uppercase tracking-[0.09em] flex items-center gap-1.5" style={{ color: 'var(--os-ink-dim)' }}>
                    <Dumbbell className="w-3 h-3" />
                    <span>Training &amp; PRs</span>
                  </div>
                  <div className="space-y-2">
                    {data.workouts.map((w) => (
                      <div key={w.id} className="p-3.5 shadow-item space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium" style={{ color: 'var(--os-ink)' }}>
                            {w.templateName}
                          </span>
                          <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
                            {w.totalSets} sets · {w.totalVolumeKg.toLocaleString()} kg
                            {w.durationMins ? ` · ${w.durationMins}m` : ''}
                          </span>
                        </div>
                        {w.prs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {w.prs.map((pr) => (
                              <span
                                key={pr.setId}
                                className="os-mono text-[10.5px] px-2 py-0.5 rounded-full well inline-flex items-center gap-1"
                                style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                {pr.exerciseName}
                                {pr.weightKg != null && pr.reps != null ? ` ${pr.weightKg}kg × ${pr.reps}` : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Memory Capsule: Reflection + Scratchpad */}
              <div className="space-y-2.5 pt-2" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
                <div className="flex items-center justify-between">
                  <span className="os-mono text-[10.5px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Memory Capsule
                  </span>
                  {isEditing && (
                    <button
                      type="button"
                      disabled={patchLogMutation.isPending}
                      onClick={() =>
                        patchLogMutation.mutate({
                          reflectionWin: winDraft,
                          reflectionBlocker: blockerDraft,
                          reflectionNext: nextDraft,
                        })
                      }
                      className="os-snap os-mono text-[11px] chrome-btn px-2.5 py-1 rounded-md font-semibold cursor-pointer"
                    >
                      Save Reflection
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    {(
                      [
                        ['Win', winDraft, setWinDraft, 'Key win yesterday...'],
                        ['Block', blockerDraft, setBlockerDraft, 'What slowed you down...'],
                        ['Next', nextDraft, setNextDraft, 'First move for today...'],
                      ] as const
                    ).map(([label, val, setter, ph]) => (
                      <label key={label} className="flex items-center gap-2.5 px-3 py-2 well well-interactive">
                        <span className="os-mono text-[11px] w-11 shrink-0" style={{ color: 'var(--os-ink-muted)' }}>
                          {label}
                        </span>
                        <input
                          value={val}
                          onChange={(e) => setter(e.target.value)}
                          placeholder={ph}
                          className="w-full bg-transparent text-[13px] focus:outline-none"
                          style={{ color: 'var(--os-ink)' }}
                        />
                      </label>
                    ))}
                  </div>
                ) : (
                  <>
                    {(data.dailyLog.reflectionWin ||
                      data.dailyLog.reflectionBlocker ||
                      data.dailyLog.reflectionNext) ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {data.dailyLog.reflectionWin && (
                          <div className="p-3 well space-y-1">
                            <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                              Win
                            </div>
                            <p className="text-[12.5px] leading-snug" style={{ color: 'var(--os-ink)' }}>
                              {data.dailyLog.reflectionWin}
                            </p>
                          </div>
                        )}
                        {data.dailyLog.reflectionBlocker && (
                          <div className="p-3 well space-y-1">
                            <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                              Blocker
                            </div>
                            <p className="text-[12.5px] leading-snug" style={{ color: 'var(--os-ink-secondary)' }}>
                              {data.dailyLog.reflectionBlocker}
                            </p>
                          </div>
                        )}
                        {data.dailyLog.reflectionNext && (
                          <div className="p-3 well space-y-1">
                            <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                              Next Move
                            </div>
                            <p className="text-[12.5px] leading-snug" style={{ color: 'var(--os-ink-secondary)' }}>
                              {data.dailyLog.reflectionNext}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[12px]" style={{ color: 'var(--os-ink-dim)' }}>
                        No reflection logged for this day.
                      </p>
                    )}
                  </>
                )}

                {data.dailyLog.scratchpadMd.trim() && (
                  <div className="p-3.5 well space-y-1.5">
                    <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                      Scratchpad
                    </div>
                    <pre
                      className="os-mono text-[12px] whitespace-pre-wrap leading-relaxed"
                      style={{ color: 'var(--os-ink-secondary)' }}
                    >
                      {data.dailyLog.scratchpadMd}
                    </pre>
                  </div>
                )}

                {isEditing && !data.dailyLog.shutdownDone && (
                  <div className="flex items-center justify-between p-3 well">
                    <div className="flex items-center gap-2">
                      <Flame className="w-3.5 h-3.5" style={{ color: 'var(--os-ink-secondary)' }} />
                      <span style={{ color: 'var(--os-ink-secondary)' }}>
                        Mark yesterday&apos;s shutdown sealed
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => patchLogMutation.mutate({ shutdownDone: true })}
                      className="os-snap chrome-btn px-3 py-1 rounded-md os-mono text-[11px] font-semibold cursor-pointer"
                    >
                      Seal Yesterday
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
