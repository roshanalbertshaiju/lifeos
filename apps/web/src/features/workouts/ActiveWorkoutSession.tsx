import { useEffect, useMemo, useRef, useState } from 'react';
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

  // Reload-resilient Rest Timer
  const [restEndEpoch, setRestEndEpoch] = useState<number | null>(() => {
    const saved = localStorage.getItem(REST_STORAGE_KEY);
    if (!saved) return null;
    const n = Number(saved);
    return !Number.isNaN(n) && n > Date.now() ? n : null;
  });
  const [restLeftSec, setRestLeftSec] = useState(0);
  const chimedRef = useRef(false);

  useEffect(() => {
    setSets(workout.sets);
  }, [workout.id]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedMins(Math.max(0, Math.floor((Date.now() - Date.parse(workout.startedAt)) / 60_000)));
    }, 15_000);
    return () => window.clearInterval(id);
  }, [workout.startedAt]);

  useEffect(() => {
    if (!restEndEpoch) {
      localStorage.removeItem(REST_STORAGE_KEY);
      setRestLeftSec(0);
      return;
    }
    localStorage.setItem(REST_STORAGE_KEY, String(restEndEpoch));
    chimedRef.current = false;

    const tick = () => {
      const left = Math.max(0, Math.ceil((restEndEpoch - Date.now()) / 1000));
      setRestLeftSec(left);
      if (left === 0) {
        if (!chimedRef.current) {
          chimedRef.current = true;
          playRestChime();
        }
        setRestEndEpoch(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 400);
    return () => window.clearInterval(id);
  }, [restEndEpoch]);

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
    setRestEndEpoch(Date.now() + Math.max(5, sec) * 1000);
  };

  const nudgeRest = (deltaSec: number) => {
    if (!restEndEpoch) return;
    const next = restEndEpoch + deltaSec * 1000;
    if (next <= Date.now()) setRestEndEpoch(null);
    else setRestEndEpoch(next);
  };

  const persistSet = (nextSet: WorkoutSetDto) => {
    setSets((prev) => {
      const idx = prev.findIndex((s) => s.id === nextSet.id);
      if (idx === -1) return [...prev, nextSet];
      const copy = [...prev];
      copy[idx] = nextSet;
      return copy;
    });
    void api.upsertWorkoutSet(workout.id, {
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
  };

  const handleToggleComplete = (s: WorkoutSetDto, ghost: GhostSetDto | undefined, ex: ExerciseDto | undefined) => {
    const nextCompleted = !s.completed;
    let nextWeight = s.weightKg;
    let nextReps = s.reps;
    let nextDur = s.durationSec;

    // 1-tap "Accept Previous" ghost auto-fill when confirming an empty row!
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
    setSets((prev) => prev.filter((s) => s.id !== setId));
    void api.deleteWorkoutSet(workout.id, setId);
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

  return (
    <div className="max-w-2xl mx-auto space-y-3 pb-24">
      {/* Active Session Header */}
      <ObsidianTile liveEdge className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-shine-bright)' }}>
              <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: 'var(--os-shine)', boxShadow: '0 0 8px var(--os-shine)' }} />
              <span>Active Session · Offline-Safe</span>
            </div>
            <h1 className="os-display text-lg mt-0.5">
              {workout.date} · {completedSetsCount}/{sets.length} sets logged
            </h1>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => void handleDiscard()}
              className="os-snap px-2.5 py-1.5 well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Discard
            </button>
            <button
              type="button"
              disabled={finishing}
              onClick={() => void handleFinish()}
              className="os-snap chrome-btn px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>{finishing ? 'Finishing...' : 'Finish Workout'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs pt-2" style={{ borderTop: '1px solid var(--os-border)' }}>
          <label className="flex items-center gap-1.5 well px-2.5 py-1">
            <span style={{ color: 'var(--os-ink-muted)' }}>BW ({weightUnit}):</span>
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
              className="w-14 bg-transparent os-mono font-semibold focus:outline-none"
            />
          </label>
          <span className="os-mono px-2.5 py-1 well" style={{ color: 'var(--os-ink-muted)' }}>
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
          <ObsidianTile key={`${block.exerciseOrder}-${block.exerciseId}`} className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="os-display text-sm">{ex?.name ?? 'Exercise'}</h2>
                <div className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                  {ex?.muscleGroup} · {exType} · rest {ex?.defaultRestSec ?? 90}s
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleAddSet(block.exerciseId, block.exerciseOrder, block.sets)}
                className="os-snap text-xs px-2.5 py-1 well cursor-pointer flex items-center gap-1"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Set</span>
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="grid grid-cols-12 px-2 os-mono" style={{ color: 'var(--os-ink-dim)' }}>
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
                    className="grid grid-cols-12 items-center gap-1 px-2 py-2 rounded-lg transition-all"
                    style={{
                      background: s.completed ? 'var(--os-done-bg)' : 'var(--os-inset-bg)',
                      border: `1px solid ${s.completed ? 'var(--os-done-border)' : 'var(--os-border)'}`,
                    }}
                  >
                    {/* Set # + Tag cycler (W / ● / F) */}
                    <div className="col-span-2 flex items-center gap-1">
                      <span className="os-mono">{s.setNo}</span>
                      <button
                        type="button"
                        onClick={() => cycleTag(s)}
                        title={`Tag: ${s.tag} (tap to cycle Warmup / Working / Failure)`}
                        className="os-snap os-mono px-1.5 py-0.5 rounded well cursor-pointer text-xs"
                        style={{
                          color:
                            s.tag === 'warmup'
                              ? 'var(--os-ink-dim)'
                              : s.tag === 'failure'
                                ? 'var(--os-shine-bright)'
                                : 'var(--os-ink)',
                          borderColor: s.tag === 'failure' ? 'var(--os-shine-rim)' : 'var(--os-border)',
                        }}
                      >
                        {s.tag === 'warmup' ? 'W' : s.tag === 'failure' ? 'F' : '●'}
                      </button>
                    </div>

                    {/* Ghost text */}
                    <span className="col-span-3 os-mono truncate" style={{ color: 'var(--os-ink-muted)' }}>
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
                            persistSet({ ...s, durationSec: v != null && !Number.isNaN(v) ? v : null });
                          }}
                          className="w-20 px-2 py-1 well bg-transparent os-mono font-semibold focus:outline-none"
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
                            persistSet({ ...s, reps: v != null && !Number.isNaN(v) ? v : null });
                          }}
                          className="w-20 px-2 py-1 well bg-transparent os-mono font-semibold focus:outline-none"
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
                              persistSet({ ...s, weightKg: v != null && !Number.isNaN(v) ? v : null });
                            }}
                            className="w-full px-1.5 py-1 well bg-transparent os-mono font-semibold focus:outline-none"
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
                              persistSet({ ...s, reps: v != null && !Number.isNaN(v) ? v : null });
                            }}
                            className="w-full px-1.5 py-1 well bg-transparent os-mono font-semibold focus:outline-none"
                          />
                        </div>
                      </>
                    )}

                    {/* 1-Tap Log & Delete */}
                    <div className="col-span-3 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(s, ghost, ex)}
                        className={`os-snap px-2.5 py-1 rounded-md os-mono cursor-pointer ${
                          s.completed ? 'chrome-btn font-bold' : 'well'
                        }`}
                        style={s.completed ? undefined : { color: 'var(--os-ink)' }}
                      >
                        {s.completed ? <Check className="w-3.5 h-3.5" strokeWidth={2.8} /> : 'Log'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSet(s.id)}
                        aria-label="Delete set"
                        className="p-1 cursor-pointer"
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
      <ObsidianTile className="p-4 space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <select
            value={addingExId}
            onChange={(e) => setAddingExId(e.target.value)}
            className="flex-1 px-3 py-2 well"
            style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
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
            className="os-snap chrome-btn px-3.5 py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-40"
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
          className="w-full p-2.5 os-mono well bg-transparent focus:outline-none resize-none"
        />
      </ObsidianTile>

      {/* Auto-Starting Sticky Rest Timer Pill */}
      {restEndEpoch && restLeftSec > 0 && (
        <div className="fixed bottom-20 md:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md">
          <div className="obsidian-tile live-shine-edge px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span
                className="w-2 h-2 rounded-full animate-pulse"
                style={{ background: 'var(--os-shine)', boxShadow: '0 0 10px var(--os-shine)' }}
              />
              <span className="text-xs font-medium">Rest Timer</span>
              <span className="os-mono text-base font-bold">{fmtSec(restLeftSec)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs os-mono">
              <button
                type="button"
                onClick={() => nudgeRest(-15)}
                className="os-snap px-2 py-1 well cursor-pointer"
              >
                -15s
              </button>
              <button
                type="button"
                onClick={() => nudgeRest(15)}
                className="os-snap px-2 py-1 well cursor-pointer"
              >
                +15s
              </button>
              <button
                type="button"
                onClick={() => setRestEndEpoch(null)}
                className="os-snap chrome-btn px-2.5 py-1 rounded-md font-semibold cursor-pointer"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Keep onRefresh referenced cleanly for future optimistic sync hooks
void (0 as unknown as ActiveWorkoutSessionProps['onRefresh']);
