import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Droplets, Moon, Plus } from 'lucide-react';
import {
  formatWaterVolume,
  getSleepTargetDate,
  resolveBedtimeLocal,
  toWallClockUtcIso,
} from '@daily-os/shared/domain';
import { api, type TodayPayloadDto } from '@/lib/api';

interface ShutdownModalProps {
  open: boolean;
  onClose: () => void;
  todayData: TodayPayloadDto | undefined;
}

type TriageAction = 'tomorrow' | 'backlog' | 'drop' | 'keep';

export function ShutdownModal({ open, onClose, todayData }: ShutdownModalProps) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [triageMap, setTriageMap] = useState<Record<string, TriageAction>>({});
  const [phoneMins, setPhoneMins] = useState('');
  const [waterMl, setWaterMl] = useState<number>(0);
  const [selectedTop3Ids, setSelectedTop3Ids] = useState<string[]>([]);
  const [newTop3Titles, setNewTop3Titles] = useState<string[]>([]);
  const [newTitleInput, setNewTitleInput] = useState('');
  const [markGoingToSleep, setMarkGoingToSleep] = useState(false);
  const [bedtimeLocal, setBedtimeLocal] = useState<Date>(() => new Date());
  const [bedPreset, setBedPreset] = useState<'now' | '+15' | '+30' | 'custom'>('now');

  const unfinishedTasks = useMemo(() => {
    if (!todayData) return [];
    return [...todayData.top3, ...todayData.todayTasks].filter((t) => t.status === 'todo');
  }, [todayData]);

  useEffect(() => {
    if (!open || !todayData) return;
    setStep(1);
    const defaults: Record<string, TriageAction> = {};
    for (const t of unfinishedTasks) {
      defaults[t.id] = 'tomorrow';
    }
    setTriageMap(defaults);
    setPhoneMins(
      todayData.dailyLog.phoneMinsManual != null ? String(todayData.dailyLog.phoneMinsManual) : '',
    );
    setWaterMl(todayData.dailyLog.waterMl ?? 0);
    setSelectedTop3Ids(todayData.tomorrowTop3.map((t) => t.id));
    setNewTop3Titles([]);
    setNewTitleInput('');
    setMarkGoingToSleep(false);
    const now = new Date();
    now.setSeconds(0, 0);
    setBedtimeLocal(now);
    setBedPreset('now');
  }, [open, todayData, unfinishedTasks]);

  const habitMutation = useMutation({
    mutationFn: ({ habitId, completed }: { habitId: string; completed: boolean }) =>
      api.logHabit(habitId, { date: todayData!.date, completed }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['today'] }),
  });

  const commitMutation = useMutation({
    mutationFn: api.commitShutdown,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['today'] });
      onClose();
    },
  });

  if (!open || !todayData) return null;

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

  const handleFinish = () => {
    const parsedPhone = phoneMins.trim() ? Number.parseInt(phoneMins.trim(), 10) : null;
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
        phoneMinsManual: parsedPhone != null && !Number.isNaN(parsedPhone) ? parsedPhone : undefined,
        waterMl,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 4, 6, 0.88)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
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
                    ? 'Daily Log Check'
                    : "Set Tomorrow's Top 3"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer os-mono"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Esc
            </button>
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
                            color: 'var(--os-ink-secondary)',
                          }}
                        >
                          ×{t.rolloverCount}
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

        {/* CARD 2: DAILY LOG CHECK */}
        {step === 2 && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 well well-interactive space-y-1.5">
                <label className="block os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-muted)' }}>
                  Phone Screen Time (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={phoneMins}
                  onChange={(e) => setPhoneMins(e.target.value)}
                  placeholder="45"
                  className="w-full os-mono text-lg font-semibold bg-transparent focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>

              <div className="p-3.5 well space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="os-mono text-[10px] uppercase tracking-[0.08em] flex items-center gap-1"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    <Droplets className="w-3 h-3" />
                    <span>Water</span>
                  </span>
                  <span className="os-mono text-[11px] font-semibold" style={{ color: 'var(--os-ink)' }}>
                    {formatWaterVolume(waterMl)} / {formatWaterVolume(todayData.settings.waterTargetMl ?? 2500)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    ['-250', -250],
                    ['+250', 250],
                    ['+500', 500],
                  ].map(([label, delta]) => (
                    <button
                      key={label as string}
                      type="button"
                      onClick={() => setWaterMl((cur) => Math.max(0, Math.min(20000, cur + (delta as number))))}
                      className="os-snap flex-1 h-7 rounded-[6px] os-mono cursor-pointer font-medium well well-interactive"
                      style={{
                        color: (delta as number) > 0 ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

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
                Select or type up to 3 non-negotiables for {todayData.tomorrowDate}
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
              {commitMutation.isPending ? 'Saving...' : 'Complete Shutdown ✓'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
