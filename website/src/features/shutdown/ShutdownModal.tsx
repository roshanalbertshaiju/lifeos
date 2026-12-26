import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioLines, Check, Droplets, Flame, Moon, Plus, RotateCcw } from 'lucide-react';
import {
  calculateSleepMinutes,
  computeDailyScore,
  computeDayTier,
  formatMinutesAsHm,
  formatWaterVolume,
  getSleepTargetDate,
  resolveBedtimeLocal,
  toWallClockUtcIso,
} from '@daily-os/shared/domain';
import { api } from '@/lib/api';

interface ShutdownModalProps {
  open: boolean;
  date: string;
  onClose: () => void;
  onStartVoiceShutdown?: () => void;
}

type TriageAction = 'tomorrow' | 'backlog' | 'drop' | 'keep';

interface SealedReceipt {
  score: number;
  tier: string;
  top3Done: number;
  top3Total: number;
  habitsDone: number;
  habitsTotal: number;
  focusMins: number;
  waterMl: number;
  waterTargetMl: number;
  streak: number;
  momentum14dPct: number;
  tomorrowArmedCount: number;
  winText: string;
}

function formatCompactHm(mins: number): string {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function ShutdownModal({
  open,
  date,
  onClose,
  onStartVoiceShutdown,
}: ShutdownModalProps) {
  const queryClient = useQueryClient();
  const todayQuery = useQuery({
    queryKey: ['today', date],
    queryFn: () => api.getToday(date),
    enabled: open,
  });
  const todayData = todayQuery.data;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [triageMap, setTriageMap] = useState<Record<string, TriageAction>>({});
  const [phoneMinsVal, setPhoneMinsVal] = useState<number>(0);
  const [waterMlVal, setWaterMlVal] = useState<number>(0);
  const [winInput, setWinInput] = useState('');
  const [selectedTop3Ids, setSelectedTop3Ids] = useState<string[]>([]);
  const [newTop3Titles, setNewTop3Titles] = useState<string[]>([]);
  const [newTitleInput, setNewTitleInput] = useState('');
  const [markGoingToSleep, setMarkGoingToSleep] = useState(false);
  const [bedtimeLocal, setBedtimeLocal] = useState<Date>(() => new Date());
  const [bedPreset, setBedPreset] = useState<'now' | '+15' | '+30' | 'custom'>('now');
  const [sealedReceipt, setSealedReceipt] = useState<SealedReceipt | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const initializedForOpenRef = useRef(false);

  const unfinishedTasks = useMemo(() => {
    if (!todayData) return [];
    return [...todayData.top3, ...todayData.todayTasks].filter((t) => t.status === 'todo');
  }, [todayData]);

  // Reset initialization gate whenever modal closes
  useEffect(() => {
    if (!open) {
      initializedForOpenRef.current = false;
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setSealedReceipt(null);
    }
  }, [open]);

  // Initialize form fields strictly ONCE per modal open (never clobber receipt or mid-flow edits on refetch)
  useEffect(() => {
    if (!open || !todayData || initializedForOpenRef.current) return;
    initializedForOpenRef.current = true;
    setSealedReceipt(null);
    setStep(1);
    const defaults: Record<string, TriageAction> = {};
    for (const t of unfinishedTasks) {
      defaults[t.id] = 'tomorrow';
    }
    setTriageMap(defaults);
    setPhoneMinsVal(todayData.dailyLog.phoneMinsManual ?? 0);
    setWaterMlVal(todayData.dailyLog.waterMl ?? 0);
    setWinInput(todayData.dailyLog.reflectionWin ?? '');
    setSelectedTop3Ids(todayData.tomorrowTop3.map((t) => t.id));
    setNewTop3Titles([]);
    setNewTitleInput('');
    setMarkGoingToSleep(false);
    const now = new Date();
    now.setSeconds(0, 0);
    setBedtimeLocal(now);
    setBedPreset('now');
  }, [open, todayData, unfinishedTasks]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const habitMutation = useMutation({
    mutationFn: ({ habitId, completed }: { habitId: string; completed: boolean }) =>
      api.logHabit(habitId, { date: todayData!.date, completed }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
    },
  });

  const commitMutation = useMutation({
    mutationFn: api.commitShutdown,
    onSuccess: async () => {
      if (todayData) {
        const scheduledHabits = todayData.habits.filter((h) => h.isScheduledToday);
        const habitsDone = scheduledHabits.filter((h) => h.log?.completed).length;
        const top3Done = todayData.top3.filter((t) => t.status === 'done').length;
        const sleepMins = calculateSleepMinutes(
          todayData.dailyLog.sleepStart,
          todayData.dailyLog.sleepEnd,
        );
        const targetMl = todayData.settings.waterTargetMl ?? 2500;
        const finalScore = computeDailyScore({
          top3Done,
          top3Total: todayData.top3.length,
          habitsDone,
          habitsTotal: scheduledHabits.length,
          sleepLogged: sleepMins != null && sleepMins > 0,
          waterMl: waterMlVal,
          waterTargetMl: targetMl,
          shutdownDone: true,
          focusMins: todayData.todayFocusMins,
        });
        const finalTier = computeDayTier(
          {
            top3Done,
            top3Total: todayData.top3.length,
            habitsDone,
            habitsTotal: scheduledHabits.length,
            sleepLogged: sleepMins != null && sleepMins > 0,
            waterMl: waterMlVal,
            waterTargetMl: targetMl,
            shutdownDone: true,
            focusMins: todayData.todayFocusMins,
          },
          finalScore,
        );
        const wasAlreadyActive = todayData.dailyScore?.tier && todayData.dailyScore.tier !== 'empty';
        const baseStreak = todayData.momentum?.activeStreak ?? 0;
        const nextStreak = wasAlreadyActive ? Math.max(1, baseStreak) : baseStreak + 1;

        setSealedReceipt({
          score: finalScore,
          tier:
            finalTier === 'full_sweep'
              ? 'Full Sweep'
              : finalTier === 'strong'
                ? 'Strong Day'
                : 'Day Sealed',
          top3Done,
          top3Total: todayData.top3.length,
          habitsDone,
          habitsTotal: scheduledHabits.length,
          focusMins: todayData.todayFocusMins,
          waterMl: waterMlVal,
          waterTargetMl: targetMl,
          streak: nextStreak,
          momentum14dPct: todayData.momentum?.momentum14dPct ?? 0,
          tomorrowArmedCount: selectedTop3Ids.length + newTop3Titles.length,
          winText: winInput.trim(),
        });
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['today'] }),
        queryClient.invalidateQueries({ queryKey: ['calendar'] }),
        queryClient.invalidateQueries({ queryKey: ['insights'] }),
      ]);

      closeTimerRef.current = window.setTimeout(() => {
        onClose();
      }, 3200);
    },
  });

  // Keyboard flow: Esc closes; Cmd/Ctrl + Enter advances steps cleanly
  useEffect(() => {
    if (!open || !todayData) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !sealedReceipt) {
        e.preventDefault();
        if (step < 3) {
          setStep((s) => (s + 1) as 1 | 2 | 3);
        } else if (!commitMutation.isPending) {
          handleFinish();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open || !todayData || typeof document === 'undefined') return null;

  const remainingHabits = todayData.habits.filter(
    (h) => h.isScheduledToday && !h.log?.completed,
  );

  // Candidates for Tomorrow's Top 3 = tasks triaged to tomorrow + existing tomorrowTop3 + backlog
  const tomorrowCandidates = [
    ...unfinishedTasks.filter((t) => triageMap[t.id] === 'tomorrow'),
    ...todayData.tomorrowTop3,
    ...todayData.backlogCandidates,
  ].filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx);

  const totalPicked = selectedTop3Ids.length + newTop3Titles.length;
  const waterTargetMl = todayData.settings.waterTargetMl ?? 2500;

  const togglePick = (id: string) => {
    setSelectedTop3Ids((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length + newTop3Titles.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const addNewTop3Title = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitleInput.trim();
    if (!clean || totalPicked >= 3) return;
    setNewTop3Titles((prev) => [...prev, clean]);
    setNewTitleInput('');
  };

  const setAllToTomorrow = () => {
    const next: Record<string, TriageAction> = {};
    for (const t of unfinishedTasks) {
      next[t.id] = 'tomorrow';
    }
    setTriageMap(next);
  };

  const handleFinish = () => {
    const sleepDate = markGoingToSleep
      ? bedPreset === 'now'
        ? new Date()
        : bedtimeLocal
      : null;
    commitMutation.mutate({
      date: todayData.date,
      tomorrowDate: todayData.tomorrowDate,
      triage: unfinishedTasks.map((t) => ({
        taskId: t.id,
        action: triageMap[t.id] ?? 'tomorrow',
      })),
      dailyLogPatch: {
        phoneMinsManual: phoneMinsVal,
        waterMl: waterMlVal,
        ...(winInput.trim() ? { reflectionWin: winInput.trim() } : {}),
      },
      tomorrowTop3Ids: selectedTop3Ids,
      tomorrowNewTop3Titles: newTop3Titles,
      ...(sleepDate
        ? {
            sleepStart: toWallClockUtcIso(sleepDate),
            sleepTargetDate: getSleepTargetDate(sleepDate),
          }
        : {}),
    });
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 4, 6, 0.88)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {sealedReceipt ? (
        /* PEAK-END CEREMONY: DAY SEALED RECEIPT */
        <div className="obsidian-tile obsidian-tile-raised w-full max-w-md p-6 space-y-5 text-center os-complete-pulse">
          <div className="space-y-1">
            <p className="os-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: 'var(--os-ink-dim)' }}>
              {todayData.date} · {sealedReceipt.tier}
            </p>
            <h2 className="os-display text-xl" style={{ color: 'var(--os-ink)' }}>
              Day Sealed
            </h2>
          </div>

          {/* Locking Score Ring */}
          <div className="relative w-28 h-28 mx-auto flex items-center justify-center">
            <svg viewBox="0 0 112 112" className="w-full h-full">
              <circle
                cx="56"
                cy="56"
                r="46"
                fill="none"
                stroke="var(--os-border)"
                strokeWidth="5"
              />
              <circle
                cx="56"
                cy="56"
                r="46"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 46}
                strokeDashoffset={2 * Math.PI * 46 * (1 - sealedReceipt.score / 100)}
                transform="rotate(-90 56 56)"
                style={{
                  transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                  filter: 'drop-shadow(0 0 8px rgba(255,255,255,0.4))',
                }}
              />
            </svg>
            <div className="absolute flex flex-col items-center">
              <span className="os-display os-mono text-2xl leading-none" style={{ color: 'var(--os-ink)' }}>
                {sealedReceipt.score}%
              </span>
              <span className="os-mono text-[10px] mt-1 flex items-center gap-1" style={{ color: 'var(--os-ink-secondary)' }}>
                <Flame className="w-3 h-3" />
                {sealedReceipt.streak}d
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs text-left">
            <div className="p-3 well">
              <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                Top 3
              </div>
              <div className="os-mono text-sm font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                {sealedReceipt.top3Done}/{sealedReceipt.top3Total}
              </div>
            </div>
            <div className="p-3 well">
              <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                Habits
              </div>
              <div className="os-mono text-sm font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                {sealedReceipt.habitsDone}/{sealedReceipt.habitsTotal}
              </div>
            </div>
            <div className="p-3 well">
              <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                Deep Work
              </div>
              <div className="os-mono text-sm font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                {formatMinutesAsHm(sealedReceipt.focusMins)}
              </div>
            </div>
            <div className="p-3 well">
              <div className="os-mono text-[10px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                Hydration
              </div>
              <div className="os-mono text-sm font-semibold mt-0.5" style={{ color: '#38BDF8' }}>
                {formatWaterVolume(sealedReceipt.waterMl)}
              </div>
            </div>
          </div>

          {sealedReceipt.winText && (
            <div className="px-3.5 py-2.5 well text-left text-xs">
              <span className="os-mono text-[10px] uppercase mr-2" style={{ color: 'var(--os-ink-dim)' }}>
                Win
              </span>
              <span style={{ color: 'var(--os-ink-secondary)' }}>{sealedReceipt.winText}</span>
            </div>
          )}

          <div className="space-y-3 pt-1">
            <p className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
              {sealedReceipt.tomorrowArmedCount > 0
                ? `${sealedReceipt.tomorrowArmedCount} ${sealedReceipt.tomorrowArmedCount === 1 ? 'priority' : 'priorities'} armed for tomorrow. Rest well.`
                : 'Today locked into your Life Ledger. Rest well.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="os-snap chrome-btn w-full py-2.5 rounded-[10px] text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="obsidian-tile obsidian-tile-raised w-full max-w-lg p-6 space-y-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-muted)' }}>
                  Step {step} of 3 · 60-Second Shutdown
                </p>
                <h2 className="os-display text-lg mt-0.5" style={{ color: 'var(--os-ink)' }}>
                  {step === 1
                    ? 'Task Triage (Smart Rollover)'
                    : step === 2
                      ? 'Quick Log & Win'
                      : "Arm Tomorrow's Top 3"}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {onStartVoiceShutdown && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartVoiceShutdown();
                    }}
                    className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer inline-flex items-center gap-1.5"
                    style={{ color: 'var(--os-ink-secondary)' }}
                    title="Complete 60s Shutdown via Coach Live Voice"
                  >
                    <AudioLines className="w-3.5 h-3.5" />
                    <span>Voice</span>
                  </button>
                )}
                {step === 1 && unfinishedTasks.length > 1 && (
                  <button
                    type="button"
                    onClick={setAllToTomorrow}
                    className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer os-mono"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    All → Tomorrow
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer os-mono"
                  style={{ color: 'var(--os-ink-muted)' }}
                >
                  Esc
                </button>
              </div>
            </div>

            {/* 3-Segment Step Progress Track */}
            <div className="grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((s) => (
                <div key={s} className="h-1 progress-track">
                  <div className="h-full progress-fill" style={{ width: step >= s ? '100%' : '0%' }} />
                </div>
              ))}
            </div>
          </div>

          {/* CARD 1: TASK TRIAGE */}
          {step === 1 && (
            <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1 text-xs">
              {unfinishedTasks.length === 0 ? (
                <div className="p-5 well text-center" style={{ color: 'var(--os-ink-muted)' }}>
                  Clean sweep — zero unfinished tasks today.
                </div>
              ) : (
                unfinishedTasks.map((t) => {
                  const selected = triageMap[t.id] ?? 'tomorrow';
                  return (
                    <div key={t.id} className="p-3.5 shadow-item space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-medium" style={{ color: 'var(--os-ink)' }}>
                          {t.title}
                        </span>
                        {t.rolloverCount > 0 && (
                          <span
                            className="os-mono text-[11px] px-2 py-0.5 rounded-full well shrink-0"
                            style={{
                              borderColor: 'var(--os-border-strong)',
                              color: t.rolloverCount >= 2 ? 'var(--os-ink)' : 'var(--os-ink-secondary)',
                            }}
                          >
                            {t.rolloverCount >= 2
                              ? `×${t.rolloverCount} · keep or cut?`
                              : `×${t.rolloverCount}`}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            ['tomorrow', '→ Tomorrow'],
                            ['backlog', 'Backlog'],
                            ['drop', 'Drop'],
                          ] as const
                        ).map(([action, label]) => {
                          const active = selected === action;
                          return (
                            <button
                              key={action}
                              type="button"
                              onClick={() => setTriageMap((m) => ({ ...m, [t.id]: action }))}
                              className={`os-snap py-1.5 rounded-[8px] cursor-pointer ${
                                active ? 'shadow-item font-medium' : 'well well-interactive'
                              }`}
                              style={{
                                background: active ? 'var(--os-inset-active)' : undefined,
                                color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                                borderColor: active ? 'var(--os-border-strong)' : undefined,
                              }}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* CARD 2: ZERO-MATH VITALS + 1-LINE WIN + REMAINING HABITS */}
          {step === 2 && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                {/* Phone Quick Tap */}
                <div className="p-3.5 well space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-muted)' }}>
                      Phone Time
                    </span>
                    {phoneMinsVal > 0 && (
                      <button
                        type="button"
                        onClick={() => setPhoneMinsVal(0)}
                        className="os-snap p-0.5 rounded hover:bg-white/[0.06] cursor-pointer"
                        style={{ color: 'var(--os-ink-dim)' }}
                        title="Reset phone time"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="os-display os-mono text-xl" style={{ color: 'var(--os-ink)' }}>
                    {formatCompactHm(phoneMinsVal)}
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        [15, '+15m'],
                        [30, '+30m'],
                        [60, '+1h'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPhoneMinsVal((v) => Math.min(1440, v + m))}
                        className="os-snap flex-1 os-mono text-[10px] py-1 well well-interactive cursor-pointer text-center"
                        style={{ color: 'var(--os-ink-secondary)' }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Water Quick Tap */}
                <div className="p-3.5 well space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-muted)' }}>
                      <Droplets className="w-3 h-3" style={{ color: '#38BDF8' }} />
                      Water
                    </span>
                    <span className="os-mono text-[10px]" style={{ color: '#38BDF8' }}>
                      goal {formatWaterVolume(waterTargetMl)}
                    </span>
                  </div>
                  <div className="os-display os-mono text-xl" style={{ color: 'var(--os-ink)' }}>
                    {formatWaterVolume(waterMlVal)}
                  </div>
                  <div className="flex items-center gap-1">
                    {[250, 500].map((ml) => (
                      <button
                        key={ml}
                        type="button"
                        onClick={() => setWaterMlVal((v) => Math.min(20000, v + ml))}
                        className="os-snap flex-1 os-mono text-[10px] py-1 well well-interactive cursor-pointer text-center"
                        style={{ color: '#38BDF8' }}
                      >
                        +{ml}ml
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Optional 1-Line Win */}
              <label className="flex items-center gap-2.5 px-3.5 py-2.5 well well-interactive cursor-text">
                <span className="os-mono text-[10.5px] uppercase tracking-[0.07em] shrink-0" style={{ color: 'var(--os-ink-muted)' }}>
                  Today&apos;s Win
                </span>
                <input
                  value={winInput}
                  onChange={(e) => setWinInput(e.target.value)}
                  placeholder="One thing that went right today (optional)..."
                  className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                  style={{ color: 'var(--os-ink)' }}
                />
              </label>

              <div className="space-y-2">
                <div className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Remaining Habits ({remainingHabits.length})
                </div>
                {remainingHabits.length === 0 ? (
                  <div className="p-3.5 well" style={{ color: 'var(--os-ink-muted)' }}>
                    All scheduled habits logged for today.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {remainingHabits.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => habitMutation.mutate({ habitId: h.id, completed: true })}
                        className="os-snap p-3 shadow-item text-left flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="truncate text-[13px]" style={{ color: 'var(--os-ink)' }}>
                          {h.name}
                        </span>
                        <span className="os-mono text-[11px] shrink-0" style={{ color: 'var(--os-ink-secondary)' }}>
                          + Log
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CARD 3: TOMORROW'S TOP 3 */}
          {step === 3 && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--os-ink-muted)' }}>
                  Pick or type up to 3 non-negotiables for {todayData.tomorrowDate}
                </span>
                <span className="os-mono font-semibold" style={{ color: 'var(--os-ink)' }}>
                  {totalPicked}/3
                </span>
              </div>

              <form onSubmit={addNewTop3Title} className="flex items-center gap-2.5 px-3 py-2.5 well well-interactive">
                <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
                <input
                  value={newTitleInput}
                  onChange={(e) => setNewTitleInput(e.target.value)}
                  disabled={totalPicked >= 3}
                  placeholder={
                    totalPicked >= 3 ? 'Top 3 full — unselect one to add more' : 'Type a new Top 3 priority & press Enter...'
                  }
                  className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                  style={{ color: 'var(--os-ink)' }}
                />
              </form>

              {newTop3Titles.length > 0 && (
                <div className="space-y-1.5">
                  {newTop3Titles.map((title, idx) => (
                    <button
                      key={`${title}-${idx}`}
                      type="button"
                      onClick={() => setNewTop3Titles((prev) => prev.filter((_, i) => i !== idx))}
                      className="os-snap w-full flex items-center justify-between px-3.5 py-2.5 shadow-item text-left cursor-pointer"
                      style={{ borderColor: 'var(--os-border-strong)' }}
                    >
                      <span className="text-[13px] font-medium" style={{ color: 'var(--os-ink)' }}>
                        {title}
                      </span>
                      <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
                        new ×
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {tomorrowCandidates.map((t) => {
                  const picked = selectedTop3Ids.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => togglePick(t.id)}
                      className={`os-snap w-full flex items-center justify-between px-3.5 py-2.5 text-left cursor-pointer ${
                        picked ? 'shadow-item' : 'well well-interactive'
                      }`}
                      style={{
                        background: picked ? 'var(--os-inset-active)' : undefined,
                        borderColor: picked ? 'var(--os-border-strong)' : undefined,
                      }}
                    >
                      <span
                        className="truncate text-[13px]"
                        style={{ color: picked ? 'var(--os-ink)' : 'var(--os-ink-secondary)' }}
                      >
                        {t.title}
                      </span>
                      <span className="w-4 h-4 rounded flex items-center justify-center shrink-0">
                        {picked && <Check className="w-3.5 h-3.5" style={{ color: 'var(--os-ink)' }} />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Optional Going to Sleep toggle */}
              <div
                className={`p-3 space-y-2.5 ${markGoingToSleep ? 'shadow-item' : 'well'}`}
                style={{
                  borderColor: markGoingToSleep ? 'var(--os-border-strong)' : undefined,
                }}
              >
                <button
                  type="button"
                  onClick={() => setMarkGoingToSleep((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Moon
                      className="w-4 h-4 shrink-0"
                      style={{ color: markGoingToSleep ? 'var(--os-signal)' : 'var(--os-ink-muted)' }}
                    />
                    <div>
                      <div
                        className="text-[13px] font-medium"
                        style={{ color: markGoingToSleep ? 'var(--os-ink)' : 'var(--os-ink-secondary)' }}
                      >
                        Mark going to sleep
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
                        {markGoingToSleep
                          ? `Bedtime ${String(bedtimeLocal.getHours()).padStart(2, '0')}:${String(bedtimeLocal.getMinutes()).padStart(2, '0')} · Wake check-in tomorrow`
                          : 'Prompts you tomorrow morning for wake time & quality'}
                      </div>
                    </div>
                  </div>
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                    style={{
                      background: markGoingToSleep ? 'var(--os-inset-active)' : 'var(--os-well-bg)',
                      border: '1px solid var(--os-border-strong)',
                    }}
                  >
                    {markGoingToSleep && <Check className="w-3 h-3" style={{ color: 'var(--os-ink)' }} />}
                  </span>
                </button>

                {markGoingToSleep && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {(
                      [
                        ['now', 'Now', 0],
                        ['+15', '+15m', 15],
                        ['+30', '+30m', 30],
                      ] as const
                    ).map(([key, label, mins]) => {
                      const active = bedPreset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            const next = new Date();
                            next.setSeconds(0, 0);
                            next.setMinutes(next.getMinutes() + mins);
                            setBedtimeLocal(next);
                            setBedPreset(key);
                          }}
                          className="os-snap os-mono text-[11px] px-2.5 py-1 rounded-[7px] cursor-pointer"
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
                    <input
                      type="time"
                      value={`${String(bedtimeLocal.getHours()).padStart(2, '0')}:${String(bedtimeLocal.getMinutes()).padStart(2, '0')}`}
                      onChange={(e) => {
                        const [h, m] = e.target.value.split(':').map(Number);
                        if (h == null || m == null || Number.isNaN(h) || Number.isNaN(m)) return;
                        setBedtimeLocal(resolveBedtimeLocal(new Date(), h, m));
                        setBedPreset('custom');
                      }}
                      aria-label="Custom bedtime"
                      className="os-mono text-[11px] px-2 py-1 rounded-[7px] well well-interactive focus:outline-none"
                      style={{
                        color: bedPreset === 'custom' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                        borderColor: bedPreset === 'custom' ? 'var(--os-border-strong)' : undefined,
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Footer Step Controls */}
          <div
            className="flex items-center justify-between pt-4 text-xs"
            style={{ borderTop: '1px solid var(--os-border-subtle)' }}
          >
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
              className="os-snap px-3.5 py-2 well well-interactive cursor-pointer disabled:opacity-35"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              ← Back
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => ((s + 1) as 1 | 2 | 3))}
                className="os-snap chrome-btn px-4 py-2 rounded-[10px] font-semibold cursor-pointer"
              >
                Next Card →
              </button>
            ) : (
              <button
                type="button"
                disabled={commitMutation.isPending}
                onClick={handleFinish}
                className="os-snap chrome-btn px-4 py-2 rounded-[10px] font-semibold cursor-pointer"
              >
                {commitMutation.isPending ? 'Sealing...' : 'Seal Day ✓'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(modal, document.body);
}
