import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Trash2, Trophy } from 'lucide-react';
import type { WorkoutSetTag } from '@daily-os/shared';
import {
  api,
  type ActiveWorkoutDto,
  type ExerciseDto,
  type GhostSetDto,
  type WorkoutFinishSummaryDto,
  type WorkoutSetDto,
} from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface ActiveWorkoutSessionProps {
  workout: ActiveWorkoutDto;
  exercises: ExerciseDto[];
  ghosts: Record<string, GhostSetDto[]>;
  weightUnit: 'kg' | 'lb';
  onFinished: (summary: WorkoutFinishSummaryDto) => void;
  onDiscarded: () => void;
  onRefresh: () => void;
}

const REST_STORAGE_KEY = 'daily-os-rest-timer-end-v1';
const REST_TOTAL_STORAGE_KEY = 'daily-os-rest-timer-total-v1';

function playRestChime() {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([120, 60, 120]);
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore audio restriction if user hasn't interacted
  }
}

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtGhost(ghost: GhostSetDto | undefined, type: ExerciseDto['type']): string {
  if (!ghost) return '—';
  if (type === 'timed') return ghost.durationSec ? `${ghost.durationSec}s` : '—';
  if (type === 'bodyweight') return ghost.reps ? `${ghost.reps} reps` : '—';
  if (type === 'weighted_bw') {
    const w = ghost.weightKg ?? 0;
    const prefix = w >= 0 ? `+${w}` : `${w}`;
    return `${prefix} × ${ghost.reps ?? 0}`;
  }
  return `${ghost.weightKg ?? 0} × ${ghost.reps ?? 0}`;
}

function RestTimerPill({
  restEndEpoch,
  restTotalSec,
  onNudge,
  onClear,
}: {
  restEndEpoch: number | null;
  restTotalSec: number;
  onNudge: (deltaSec: number) => void;
  onClear: () => void;
}) {
  const [restLeftSec, setRestLeftSec] = useState(0);
  const chimedRef = useRef(false);

  useEffect(() => {
    if (!restEndEpoch) {
      localStorage.removeItem(REST_STORAGE_KEY);
      localStorage.removeItem(REST_TOTAL_STORAGE_KEY);
      setRestLeftSec(0);
      return;
    }
    localStorage.setItem(REST_STORAGE_KEY, String(restEndEpoch));
    localStorage.setItem(REST_TOTAL_STORAGE_KEY, String(restTotalSec));
    chimedRef.current = false;

    const tick = () => {
      const left = Math.max(0, Math.ceil((restEndEpoch - Date.now()) / 1000));
      setRestLeftSec(left);
      if (left === 0) {
        if (!chimedRef.current) {
          chimedRef.current = true;
          playRestChime();
        }
        onClear();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [restEndEpoch, restTotalSec, onClear]);

  if (!restEndEpoch || restLeftSec <= 0) return null;

  const restPct =
    restTotalSec > 0 ? Math.min(100, Math.max(0, Math.round((restLeftSec / restTotalSec) * 100))) : 0;

  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md">
      <div className="obsidian-tile obsidian-tile-raised relative overflow-hidden px-4 py-3 flex items-center justify-between">
        <div
          className="absolute top-0 left-0 h-[2px] progress-fill"
          style={{ width: `${restPct}%`, borderRadius: 0 }}
        />

        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full animate-pulse"
            style={{ background: 'var(--os-signal)', boxShadow: '0 0 10px rgba(255,255,255,0.45)' }}
          />
          <span className="text-xs font-medium" style={{ color: 'var(--os-ink-muted)' }}>
            Rest
          </span>
          <span className="os-mono text-base font-semibold" style={{ color: 'var(--os-ink)' }}>
            {fmtSec(restLeftSec)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-xs os-mono">
          <button
            type="button"
            onClick={() => onNudge(-15)}
            className="os-snap px-2.5 py-1 well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            -15s
          </button>
          <button
            type="button"
            onClick={() => onNudge(15)}
            className="os-snap px-2.5 py-1 well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink-secondary)' }}
          >
            +15s
          </button>
          <button
            type="button"
            onClick={onClear}
            className="os-snap chrome-btn px-3 py-1 rounded-md font-semibold cursor-pointer"
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}

export function ActiveWorkoutSession({
  workout,
  exercises,
  ghosts,
  weightUnit,
  onFinished,
  onDiscarded,
  onRefresh,
}: ActiveWorkoutSessionProps) {
  const [sets, setSets] = useState<WorkoutSetDto[]>(workout.sets);
  const [bwInput, setBwInput] = useState(
    workout.bodyweightKg != null ? String(workout.bodyweightKg) : '',
  );
  const [notes, setNotes] = useState(workout.notes || '');
  const [addingExId, setAddingExId] = useState('');
  const [finishing, setFinishing] = useState(false);

  // Elapsed session minutes
  const [elapsedMins, setElapsedMins] = useState(() =>
    Math.max(0, Math.floor((Date.now() - Date.parse(workout.startedAt)) / 60_000)),
  );

  // Reload-resilient Rest Timer with total duration for draining progress hairline
  const [restEndEpoch, setRestEndEpoch] = useState<number | null>(() => {
    const saved = localStorage.getItem(REST_STORAGE_KEY);
    if (!saved) return null;
    const n = Number(saved);
    return !Number.isNaN(n) && n > Date.now() ? n : null;
  });
  const [restTotalSec, setRestTotalSec] = useState<number>(() => {
    const saved = localStorage.getItem(REST_TOTAL_STORAGE_KEY);
    const n = saved ? Number(saved) : 90;
    return !Number.isNaN(n) && n > 0 ? n : 90;
  });

  // Per-set debounce timers so typing weight/reps doesn't fire a network request per keystroke
  const pendingSetTimersRef = useRef<Map<string, number>>(new Map());
  const pendingSetPayloadsRef = useRef<Map<string, WorkoutSetDto>>(new Map());

  useEffect(() => {
    setSets(workout.sets);
    setBwInput(workout.bodyweightKg != null ? String(workout.bodyweightKg) : '');
    setNotes(workout.notes || '');
  }, [workout.id]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedMins(Math.max(0, Math.floor((Date.now() - Date.parse(workout.startedAt)) / 60_000)));
    }, 15_000);
    return () => window.clearInterval(id);
  }, [workout.startedAt]);

  useEffect(() => {
    return () => {
      for (const timer of pendingSetTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      pendingSetTimersRef.current.clear();
      // Flush pending debounced set edits on unmount so recent gym entries are never dropped
      const pending = Array.from(pendingSetPayloadsRef.current.values());
      pendingSetPayloadsRef.current.clear();
      for (const s of pending) {
        void api
          .upsertWorkoutSet(workout.id, {
            id: s.id,
            exerciseId: s.exerciseId,
            exerciseOrder: s.exerciseOrder,
            setNo: s.setNo,
            supersetGroup: s.supersetGroup,
            weightKg: s.weightKg,
            reps: s.reps,
            durationSec: s.durationSec,
            tag: s.tag,
            completed: s.completed,
          })
          .catch(() => undefined);
      }
    };
  }, [workout.id]);

  const exerciseMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  // Group sets by (exerciseOrder, exerciseId) preserving gym sequence
  const exerciseBlocks = useMemo(() => {
    const map = new Map<string, { exerciseId: string; exerciseOrder: number; sets: WorkoutSetDto[] }>();
    const sorted = [...sets].sort((a, b) => a.exerciseOrder - b.exerciseOrder || a.setNo - b.setNo);
    for (const s of sorted) {
      const key = `${s.exerciseOrder}:${s.exerciseId}`;
      const block = map.get(key) ?? {
        exerciseId: s.exerciseId,
        exerciseOrder: s.exerciseOrder,
        sets: [],
      };
      block.sets.push(s);
      map.set(key, block);
    }
    return Array.from(map.values());
  }, [sets]);

  const startRest = (sec: number) => {
    const dur = Math.max(5, sec);
    setRestTotalSec(dur);
    setRestEndEpoch(Date.now() + dur * 1000);
  };

  const clearRest = useCallback(() => setRestEndEpoch(null), []);

  const nudgeRest = useCallback((deltaSec: number) => {
    setRestEndEpoch((prev) => {
      if (!prev) return null;
      const next = prev + deltaSec * 1000;
      if (next <= Date.now()) return null;
      const newLeft = Math.ceil((next - Date.now()) / 1000);
      setRestTotalSec((cur) => (newLeft > cur ? newLeft : cur));
      return next;
    });
  }, []);

  const sendSetToApi = (nextSet: WorkoutSetDto) =>
    api.upsertWorkoutSet(workout.id, {
      id: nextSet.id,
      exerciseId: nextSet.exerciseId,
      exerciseOrder: nextSet.exerciseOrder,
      setNo: nextSet.setNo,
      supersetGroup: nextSet.supersetGroup,
      weightKg: nextSet.weightKg,
      reps: nextSet.reps,
      durationSec: nextSet.durationSec,
      tag: nextSet.tag,
      completed: nextSet.completed,
    });

  const flushAllPendingSets = async () => {
    const jobs: Array<Promise<unknown>> = [];
    for (const [setId, timer] of pendingSetTimersRef.current.entries()) {
      window.clearTimeout(timer);
      const payload = pendingSetPayloadsRef.current.get(setId);
      if (payload) jobs.push(sendSetToApi(payload));
    }
    pendingSetTimersRef.current.clear();
    pendingSetPayloadsRef.current.clear();
    if (jobs.length > 0) await Promise.all(jobs);
  };

  const persistSet = (nextSet: WorkoutSetDto, debounceMs = 0) => {
    setSets((prev) => {
      const idx = prev.findIndex((s) => s.id === nextSet.id);
      if (idx === -1) return [...prev, nextSet];
      const copy = [...prev];
      copy[idx] = nextSet;
      return copy;
    });

    const existingTimer = pendingSetTimersRef.current.get(nextSet.id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      pendingSetTimersRef.current.delete(nextSet.id);
    }

    if (debounceMs > 0) {
      pendingSetPayloadsRef.current.set(nextSet.id, nextSet);
      const timerId = window.setTimeout(() => {
        pendingSetTimersRef.current.delete(nextSet.id);
        const latest = pendingSetPayloadsRef.current.get(nextSet.id);
        pendingSetPayloadsRef.current.delete(nextSet.id);
        if (latest) void sendSetToApi(latest);
      }, debounceMs);
      pendingSetTimersRef.current.set(nextSet.id, timerId);
    } else {
      pendingSetPayloadsRef.current.delete(nextSet.id);
      void sendSetToApi(nextSet);
    }
  };

  const handleToggleComplete = (s: WorkoutSetDto, ghost: GhostSetDto | undefined, ex: ExerciseDto | undefined) => {
    const nextCompleted = !s.completed;
    let nextWeight = s.weightKg;
    let nextReps = s.reps;
    let nextDur = s.durationSec;

    // 1-tap "Accept Previous" ghost auto-fill when confirming an empty row
    if (nextCompleted && ghost) {
      if (ex?.type === 'timed') {
        if (nextDur == null) nextDur = ghost.durationSec;
      } else if (ex?.type === 'bodyweight') {
        if (nextReps == null) nextReps = ghost.reps;
      } else {
        if (nextWeight == null) nextWeight = ghost.weightKg;
        if (nextReps == null) nextReps = ghost.reps;
      }
    }

    persistSet({
      ...s,
      weightKg: nextWeight,
      reps: nextReps,
      durationSec: nextDur,
      completed: nextCompleted,
    });

    if (nextCompleted) {
      startRest(ex?.defaultRestSec ?? 90);
    }
  };

  const cycleTag = (s: WorkoutSetDto) => {
    const order: WorkoutSetTag[] = ['working', 'warmup', 'failure'];
    const next = order[(order.indexOf(s.tag) + 1) % order.length]!;
    persistSet({ ...s, tag: next });
  };

  const handleAddSet = (exerciseId: string, exerciseOrder: number, existingSets: WorkoutSetDto[]) => {
    const last = existingSets[existingSets.length - 1];
    const nextSet: WorkoutSetDto = {
      id: crypto.randomUUID(),
      workoutId: workout.id,
      exerciseId,
      exerciseOrder,
      setNo: (last?.setNo ?? 0) + 1,
      supersetGroup: last?.supersetGroup ?? null,
      weightKg: last?.weightKg ?? null,
      reps: last?.reps ?? null,
      durationSec: last?.durationSec ?? null,
      tag: 'working',
      completed: false,
      isPr: false,
      prTypes: null,
    };
    persistSet(nextSet);
  };

  const handleDeleteSet = (setId: string) => {
    // Cancel any pending debounced upsert for this set so it cannot re-insert after deletion
    const pendingTimer = pendingSetTimersRef.current.get(setId);
    if (pendingTimer !== undefined) {
      window.clearTimeout(pendingTimer);
      pendingSetTimersRef.current.delete(setId);
    }
    pendingSetPayloadsRef.current.delete(setId);
    setSets((prev) => prev.filter((s) => s.id !== setId));
    void api.deleteWorkoutSet(workout.id, setId).catch(() => undefined);
  };

  const handleAddExercise = () => {
    if (!addingExId) return;
    const nextOrder =
      exerciseBlocks.reduce((m, b) => Math.max(m, b.exerciseOrder), -1) + 1;
    handleAddSet(addingExId, nextOrder, []);
    setAddingExId('');
  };

  const handleFinish = async () => {
    setFinishing(true);
    try {
      await flushAllPendingSets();
      const bwNum = bwInput.trim() ? Number.parseFloat(bwInput.trim()) : null;
      const { summary } = await api.finishWorkout(workout.id, {
        bodyweightKg: bwNum != null && !Number.isNaN(bwNum) ? bwNum : null,
        notes,
      });
      setRestEndEpoch(null);
      onFinished(summary);
    } finally {
      setFinishing(false);
    }
  };

  const handleDiscard = async () => {
    await api.deleteWorkout(workout.id);
    setRestEndEpoch(null);
    onDiscarded();
  };

  const completedSetsCount = sets.filter((s) => s.completed).length;
  const sessionPct = sets.length > 0 ? Math.round((completedSetsCount / sets.length) * 100) : 0;

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-28">
      {/* Active Session Header (Plane 3: Raised) */}
      <ObsidianTile variant="raised" className="p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-secondary)' }}>
              <span
                className="w-2 h-2 rounded-full animate-pulse"
                style={{ background: 'var(--os-signal)', boxShadow: '0 0 8px rgba(255,255,255,0.4)' }}
              />
              <span>Active Session · Offline-Safe</span>
            </div>
            <h1 className="os-display text-lg mt-1" style={{ color: 'var(--os-ink)' }}>
              {workout.date} · {completedSetsCount}/{sets.length} sets logged
            </h1>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => void handleDiscard()}
              className="os-snap px-3 py-2 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Discard
            </button>
            <button
              type="button"
              disabled={finishing}
              onClick={() => void handleFinish()}
              className="os-snap chrome-btn px-4 py-2 rounded-[10px] font-semibold cursor-pointer flex items-center gap-1.5"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>{finishing ? 'Finishing...' : 'Finish Workout'}</span>
            </button>
          </div>
        </div>

        {/* Session Set Progress Track */}
        <div className="h-1.5 w-full progress-track">
          <div className="h-full progress-fill" style={{ width: `${sessionPct}%` }} />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs pt-1">
          <label className="flex items-center gap-2 well well-interactive px-3 py-1.5">
            <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
              BW ({weightUnit})
            </span>
            <input
              type="number"
              step="0.1"
              value={bwInput}
              onChange={(e) => setBwInput(e.target.value)}
              onBlur={() => {
                const n = bwInput.trim() ? Number.parseFloat(bwInput.trim()) : null;
                if (n === null || !Number.isNaN(n)) {
                  void api.updateWorkout(workout.id, { bodyweightKg: n });
                }
              }}
              placeholder="74.0"
              className="w-14 bg-transparent os-mono font-semibold focus:outline-none text-right"
              style={{ color: 'var(--os-ink)' }}
            />
          </label>
          <span className="os-mono text-[11px] px-3 py-1.5 well" style={{ color: 'var(--os-ink-muted)' }}>
            {elapsedMins}m elapsed
          </span>
        </div>
      </ObsidianTile>

      {/* Exercise Cards (Single-Column Gym Rail) */}
      {exerciseBlocks.map((block) => {
        const ex = exerciseMap.get(block.exerciseId);
        const exType = ex?.type ?? 'weighted';
        const exGhosts = ghosts[block.exerciseId] ?? [];
        let workingIndex = 0;

        return (
          <ObsidianTile key={`${block.exerciseOrder}-${block.exerciseId}`} className="p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
                  {ex?.name ?? 'Exercise'}
                </h2>
                <div className="os-mono text-[11px] mt-0.5" style={{ color: 'var(--os-ink-dim)' }}>
                  {ex?.muscleGroup} · {exType} · rest {ex?.defaultRestSec ?? 90}s
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleAddSet(block.exerciseId, block.exerciseOrder, block.sets)}
                className="os-snap text-xs px-3 py-1.5 well well-interactive cursor-pointer flex items-center gap-1"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Set</span>
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-12 px-2.5 os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                <span className="col-span-2">SET</span>
                <span className="col-span-3">PREV</span>
                {exType === 'timed' ? (
                  <span className="col-span-4">SEC</span>
                ) : exType === 'bodyweight' ? (
                  <span className="col-span-4">REPS</span>
                ) : (
                  <>
                    <span className="col-span-2">{exType === 'weighted_bw' ? '+KG' : weightUnit.toUpperCase()}</span>
                    <span className="col-span-2">REPS</span>
                  </>
                )}
                <span className="col-span-3 text-right">LOG</span>
              </div>

              {block.sets.map((s) => {
                // Align working-set ghost history cleanly even if extra warmups are inserted
                const ghost = s.tag === 'warmup' ? undefined : exGhosts[workingIndex++];
                return (
                  <div
                    key={s.id}
                    className={`grid grid-cols-12 items-center gap-1.5 px-2.5 py-2.5 ${
                      s.completed ? 'shadow-settled' : 'shadow-item'
                    }`}
                  >
                    {/* Set # + Tag cycler (W / ● / F) */}
                    <div className="col-span-2 flex items-center gap-1.5">
                      <span
                        className="os-mono text-xs"
                        style={{ color: s.completed ? 'var(--os-ink-dim)' : 'var(--os-ink-secondary)' }}
                      >
                        {s.setNo}
                      </span>
                      <button
                        type="button"
                        onClick={() => cycleTag(s)}
                        title={`Tag: ${s.tag} (tap to cycle Warmup / Working / Failure)`}
                        className="os-snap os-mono px-1.5 py-0.5 rounded well well-interactive cursor-pointer text-[11px]"
                        style={{
                          color:
                            s.tag === 'warmup'
                              ? 'var(--os-ink-dim)'
                              : s.tag === 'failure'
                                ? 'var(--os-ink)'
                                : 'var(--os-ink-secondary)',
                          borderColor: s.tag === 'failure' ? 'var(--os-border-strong)' : undefined,
                        }}
                      >
                        {s.tag === 'warmup' ? 'W' : s.tag === 'failure' ? 'F' : '●'}
                      </button>
                    </div>

                    {/* Ghost text */}
                    <span className="col-span-3 os-mono text-[11px] truncate" style={{ color: 'var(--os-ink-dim)' }}>
                      {fmtGhost(ghost, exType)}
                    </span>

                    {/* Adaptive Inputs */}
                    {exType === 'timed' ? (
                      <div className="col-span-4">
                        <input
                          type="number"
                          min={0}
                          value={s.durationSec ?? ''}
                          placeholder={ghost?.durationSec != null ? String(ghost.durationSec) : '60'}
                          onChange={(e) => {
                            const v = e.target.value === '' ? null : Number.parseInt(e.target.value, 10);
                            persistSet({ ...s, durationSec: v != null && !Number.isNaN(v) ? v : null }, 350);
                          }}
                          className="w-20 px-2.5 py-1.5 well well-interactive bg-transparent os-mono text-[13px] font-semibold focus:outline-none"
                          style={{ color: s.completed ? 'var(--os-ink-muted)' : 'var(--os-ink)' }}
                        />
                      </div>
                    ) : exType === 'bodyweight' ? (
                      <div className="col-span-4">
                        <input
                          type="number"
                          min={0}
                          value={s.reps ?? ''}
                          placeholder={ghost?.reps != null ? String(ghost.reps) : '10'}
                          onChange={(e) => {
                            const v = e.target.value === '' ? null : Number.parseInt(e.target.value, 10);
                            persistSet({ ...s, reps: v != null && !Number.isNaN(v) ? v : null }, 350);
                          }}
                          className="w-20 px-2.5 py-1.5 well well-interactive bg-transparent os-mono text-[13px] font-semibold focus:outline-none"
                          style={{ color: s.completed ? 'var(--os-ink-muted)' : 'var(--os-ink)' }}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="col-span-2">
                          <input
                            type="number"
                            step="2.5"
                            value={s.weightKg ?? ''}
                            placeholder={ghost?.weightKg != null ? String(ghost.weightKg) : '0'}
                            onChange={(e) => {
                              const v = e.target.value === '' ? null : Number.parseFloat(e.target.value);
                              persistSet({ ...s, weightKg: v != null && !Number.isNaN(v) ? v : null }, 350);
                            }}
                            className="w-full px-2 py-1.5 well well-interactive bg-transparent os-mono text-[13px] font-semibold focus:outline-none"
                            style={{ color: s.completed ? 'var(--os-ink-muted)' : 'var(--os-ink)' }}
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min={0}
                            value={s.reps ?? ''}
                            placeholder={ghost?.reps != null ? String(ghost.reps) : '8'}
                            onChange={(e) => {
                              const v = e.target.value === '' ? null : Number.parseInt(e.target.value, 10);
                              persistSet({ ...s, reps: v != null && !Number.isNaN(v) ? v : null }, 350);
                            }}
                            className="w-full px-2 py-1.5 well well-interactive bg-transparent os-mono text-[13px] font-semibold focus:outline-none"
                            style={{ color: s.completed ? 'var(--os-ink-muted)' : 'var(--os-ink)' }}
                          />
                        </div>
                      </>
                    )}

                    {/* 1-Tap Log & Delete (Flipped Hierarchy: pending crisp, completed recessed) */}
                    <div className="col-span-3 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(s, ghost, ex)}
                        className={`os-snap px-3 py-1.5 rounded-[8px] os-mono text-[11px] font-semibold cursor-pointer flex items-center justify-center ${
                          s.completed ? 'well' : 'shadow-item'
                        }`}
                        style={
                          s.completed
                            ? { color: 'var(--os-ink-secondary)', borderColor: 'var(--os-border-strong)' }
                            : { color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }
                        }
                      >
                        {s.completed ? <Check className="w-3.5 h-3.5" strokeWidth={2.6} /> : 'Log'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSet(s.id)}
                        aria-label="Delete set"
                        className="p-1 rounded hover:bg-white/[0.06] cursor-pointer"
                        style={{ color: 'var(--os-ink-dim)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </ObsidianTile>
        );
      })}

      {/* Add Exercise + Session Notes */}
      <ObsidianTile variant="quiet" className="p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <select
            value={addingExId}
            onChange={(e) => setAddingExId(e.target.value)}
            className="flex-1 px-3 py-2 well well-interactive focus:outline-none"
            style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
          >
            <option value="">+ Add exercise to session...</option>
            {exercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.muscleGroup})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!addingExId}
            onClick={handleAddExercise}
            className="os-snap chrome-btn px-4 py-2 rounded-[10px] font-semibold cursor-pointer disabled:opacity-35"
          >
            Add
          </button>
        </div>

        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => void api.updateWorkout(workout.id, { notes })}
          placeholder="Session notes (sleep feel, joint cues, next session target)..."
          className="w-full p-3 os-mono well well-interactive bg-transparent focus:outline-none resize-none placeholder:text-[var(--os-ink-dim)]"
        />
      </ObsidianTile>

      {/* Auto-Starting Sticky Rest Timer Pill (isolated leaf — ticks never re-render inputs) */}
      <RestTimerPill
        restEndEpoch={restEndEpoch}
        restTotalSec={restTotalSec}
        onNudge={nudgeRest}
        onClear={clearRest}
      />
    </div>
  );
}

// Keep onRefresh referenced cleanly for future optimistic sync hooks
void (0 as unknown as ActiveWorkoutSessionProps['onRefresh']);
