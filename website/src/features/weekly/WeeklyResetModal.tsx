import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioLines, Check, Plus, Sparkles, X } from 'lucide-react';
import { api } from '@/lib/api';

interface WeeklyResetModalProps {
  open: boolean;
  date: string;
  onClose: () => void;
  onStartVoiceReset?: () => void;
}

type PruneAction = 'keep' | 'backlog' | 'drop';

export function WeeklyResetModal({
  open,
  date,
  onClose,
  onStartVoiceReset,
}: WeeklyResetModalProps) {
  const queryClient = useQueryClient();
  const resetQuery = useQuery({
    queryKey: ['weekly-reset', date],
    queryFn: () => api.getWeeklyReset(date),
    enabled: open,
    staleTime: 30_000,
  });
  const data = resetQuery.data;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [topWin, setTopWin] = useState('');
  const [topBlocker, setTopBlocker] = useState('');
  const [pruneMap, setPruneMap] = useState<Record<string, PruneAction>>({});
  const [newTargets, setNewTargets] = useState<string[]>([]);
  const [targetDraft, setTargetDraft] = useState('');
  const [sealedDone, setSealedDone] = useState(false);

  useEffect(() => {
    if (!open) {
      setStep(1);
      setSealedDone(false);
      setNewTargets([]);
      setTargetDraft('');
    }
  }, [open]);

  const initializedWeekRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedWeekRef.current = null;
      return;
    }
    if (!data || initializedWeekRef.current === data.weekKey) return;
    initializedWeekRef.current = data.weekKey;
    setTopWin(data.topWin || data.reflections[0]?.win || '');
    setTopBlocker(data.topBlocker || data.reflections.find((r) => r.blocker)?.blocker || '');
    const initialPrune: Record<string, PruneAction> = {};
    for (const t of data.stuckTasks) {
      initialPrune[t.id] = 'backlog';
    }
    setPruneMap(initialPrune);
  }, [open, data]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const commitMutation = useMutation({
    mutationFn: api.commitWeeklyReset,
    onSuccess: async () => {
      setSealedDone(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['today'] }),
        queryClient.invalidateQueries({ queryKey: ['weekly-reset'] }),
        queryClient.invalidateQueries({ queryKey: ['targets'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['insights'] }),
      ]);
    },
  });

  if (!open || typeof document === 'undefined') return null;

  const addDraftTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = targetDraft.trim();
    if (!clean || newTargets.length >= 6) return;
    setNewTargets((prev) => [...prev, clean]);
    setTargetDraft('');
  };

  const handleSeal = () => {
    if (!data || commitMutation.isPending) return;
    const pendingDraft = targetDraft.trim();
    const finalTargets = (pendingDraft ? [...newTargets, pendingDraft] : newTargets).slice(0, 6);
    commitMutation.mutate({
      weekKey: data.weekKey,
      nextWeekKey: data.nextWeekKey,
      topWin: topWin.trim(),
      topBlocker: topBlocker.trim(),
      aiSummary: data.aiSummary,
      pruneTasks: data.stuckTasks.map((t) => ({
        taskId: t.id,
        action: pruneMap[t.id] ?? 'keep',
      })),
      nextWeekTargets: finalTargets,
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
      {sealedDone ? (
        <div className="obsidian-tile obsidian-tile-raised w-full max-w-md p-6 space-y-4 text-center os-complete-pulse">
          <div className="w-11 h-11 rounded-full well mx-auto flex items-center justify-center">
            <Check className="w-5 h-5" style={{ color: 'var(--os-signal)' }} />
          </div>
          <div className="space-y-1">
            <p className="os-mono text-[10.5px] uppercase tracking-[0.1em]" style={{ color: 'var(--os-ink-dim)' }}>
              {data?.weekKey} Sealed
            </p>
            <h2 className="os-display text-xl" style={{ color: 'var(--os-ink)' }}>
              Ready for {data?.nextWeekKey}
            </h2>
            <p className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
              Reflections logged, dead weight pruned, and next week’s targets armed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="os-snap chrome-btn w-full py-2.5 rounded-[10px] text-xs font-semibold cursor-pointer"
          >
            Back to Today
          </button>
        </div>
      ) : (
        <div className="obsidian-tile obsidian-tile-raised w-full max-w-lg p-6 space-y-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-muted)' }}>
                  Step {step} of 3 · Weekly Reset ({data?.weekKey ?? '…'})
                </p>
                <h2 className="os-display text-lg mt-0.5" style={{ color: 'var(--os-ink)' }}>
                  {step === 1
                    ? 'Week in Review'
                    : step === 2
                      ? 'Prune Dead Weight'
                      : `Arm ${data?.nextWeekKey ?? 'Next Week'} Targets`}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {onStartVoiceReset && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartVoiceReset();
                    }}
                    className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer inline-flex items-center gap-1.5"
                    style={{ color: 'var(--os-ink-secondary)' }}
                    title="Do Weekly Reset via Coach Live Voice"
                  >
                    <AudioLines className="w-3.5 h-3.5" />
                    <span>Voice</span>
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

            <div className="grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((s) => (
                <div key={s} className="h-1 progress-track">
                  <div className="h-full progress-fill" style={{ width: step >= s ? '100%' : '0%' }} />
                </div>
              ))}
            </div>
          </div>

          {resetQuery.isLoading || !data ? (
            <div className="py-10 text-center os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              Synthesizing your week…
            </div>
          ) : (
            <>
              {step === 1 && (
                <div className="space-y-3.5 text-xs max-h-[56vh] overflow-y-auto pr-1">
                  {data.aiSummary && (
                    <div className="p-3.5 well space-y-1.5" style={{ borderColor: 'var(--os-border-strong)' }}>
                      <div className="os-mono text-[10px] uppercase tracking-[0.08em] flex items-center gap-1.5" style={{ color: 'var(--os-ink-dim)' }}>
                        <Sparkles className="w-3 h-3" style={{ color: 'var(--os-signal)' }} />
                        <span>Coach Synthesis</span>
                      </div>
                      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--os-ink)' }}>
                        {data.aiSummary}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-2">
                    <div className="p-2.5 well">
                      <div className="os-mono text-[9.5px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                        Habits
                      </div>
                      <div className="os-mono text-base font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                        {data.stats.habitCompletionPct}%
                      </div>
                    </div>
                    <div className="p-2.5 well">
                      <div className="os-mono text-[9.5px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                        Focus
                      </div>
                      <div className="os-mono text-base font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                        {data.stats.deepWorkHours}h
                      </div>
                    </div>
                    <div className="p-2.5 well">
                      <div className="os-mono text-[9.5px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                        Tasks
                      </div>
                      <div className="os-mono text-base font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                        {data.stats.tasksCompleted}
                      </div>
                    </div>
                    <div className="p-2.5 well">
                      <div className="os-mono text-[9.5px] uppercase" style={{ color: 'var(--os-ink-dim)' }}>
                        Workouts
                      </div>
                      <div className="os-mono text-base font-semibold mt-0.5" style={{ color: 'var(--os-ink)' }}>
                        {data.stats.workoutsCompleted}
                      </div>
                    </div>
                  </div>

                  {data.habitDropoffs.length > 0 && (
                    <div className="p-3 well space-y-1.5">
                      <div className="os-mono text-[10px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                        Habit Drop-Offs
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {data.habitDropoffs.map((h) => (
                          <span
                            key={h.id}
                            className="os-mono text-[11px] px-2 py-0.5 rounded-full well"
                            style={{ color: 'var(--os-ink-secondary)' }}
                          >
                            {h.name} · {h.pct}%
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <input
                      value={topWin}
                      onChange={(e) => setTopWin(e.target.value)}
                      placeholder="Biggest win this week..."
                      className="w-full px-3 py-2 text-[13px] well well-interactive bg-transparent focus:outline-none"
                      style={{ color: 'var(--os-ink)' }}
                    />
                    <input
                      value={topBlocker}
                      onChange={(e) => setTopBlocker(e.target.value)}
                      placeholder="Main recurring blocker to fix..."
                      className="w-full px-3 py-2 text-[13px] well well-interactive bg-transparent focus:outline-none"
                      style={{ color: 'var(--os-ink)' }}
                    />
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1 text-xs">
                  {data.stuckTasks.length === 0 ? (
                    <div className="p-5 well text-center" style={{ color: 'var(--os-ink-muted)' }}>
                      Zero chronically rolled-over tasks (3×+). Your list is clean.
                    </div>
                  ) : (
                    data.stuckTasks.map((t) => {
                      const selected = pruneMap[t.id] ?? 'backlog';
                      return (
                        <div key={t.id} className="p-3.5 shadow-item space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13.5px] font-medium truncate" style={{ color: 'var(--os-ink)' }}>
                              {t.title}
                            </span>
                            <span
                              className="os-mono text-[11px] px-2 py-0.5 rounded-full well shrink-0"
                              style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink-secondary)' }}
                            >
                              Rolled {t.rolloverCount}×
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                ['backlog', 'Backlog'],
                                ['drop', 'Drop'],
                                ['keep', 'Keep'],
                              ] as const
                            ).map(([action, label]) => {
                              const active = selected === action;
                              return (
                                <button
                                  key={action}
                                  type="button"
                                  onClick={() => setPruneMap((m) => ({ ...m, [t.id]: action }))}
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

              {step === 3 && (
                <div className="space-y-3 text-xs max-h-[52vh] overflow-y-auto pr-1">
                  {data.nextWeekTargets.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                        Already Set for {data.nextWeekKey}
                      </div>
                      {data.nextWeekTargets.map((tg) => (
                        <div key={tg.id} className="px-3 py-2 well text-[13px]" style={{ color: 'var(--os-ink-secondary)' }}>
                          {tg.title}
                        </div>
                      ))}
                    </div>
                  )}

                  {newTargets.length > 0 && (
                    <div className="space-y-1.5">
                      {newTargets.map((title, idx) => (
                        <div
                          key={`${title}-${idx}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 shadow-item"
                        >
                          <span className="text-[13px]" style={{ color: 'var(--os-ink)' }}>
                            {title}
                          </span>
                          <button
                            type="button"
                            onClick={() => setNewTargets((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 cursor-pointer"
                            style={{ color: 'var(--os-ink-dim)' }}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={addDraftTarget} className="flex items-center gap-2">
                    <input
                      value={targetDraft}
                      onChange={(e) => setTargetDraft(e.target.value)}
                      placeholder={`Add target for ${data.nextWeekKey}...`}
                      className="flex-1 px-3 py-2 text-[13px] well well-interactive bg-transparent focus:outline-none"
                      style={{ color: 'var(--os-ink)' }}
                    />
                    <button
                      type="submit"
                      className="os-snap px-3 py-2 well well-interactive cursor-pointer inline-flex items-center gap-1"
                      style={{ color: 'var(--os-ink-secondary)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </form>
                </div>
              )}

              <div className="flex items-center justify-between pt-2" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
                    className="os-snap px-3.5 py-2 text-xs well well-interactive cursor-pointer"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    Back
                  </button>
                ) : (
                  <span className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                    {data.fromDate} → {data.toDate}
                  </span>
                )}

                {step < 3 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
                    className="os-snap chrome-btn px-4 py-2 rounded-[10px] text-xs font-semibold cursor-pointer"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={commitMutation.isPending}
                    onClick={handleSeal}
                    className="os-snap chrome-btn px-4 py-2 rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {commitMutation.isPending ? 'Sealing…' : 'Seal Week'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  return createPortal(modal, document.body);
}
