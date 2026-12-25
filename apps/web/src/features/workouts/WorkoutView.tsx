import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dumbbell, Play, Plus, Trophy } from 'lucide-react';
import type { ExerciseType } from '@daily-os/shared';
import { api, type WorkoutFinishSummaryDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { ActiveWorkoutSession } from './ActiveWorkoutSession';

interface WorkoutViewProps {
  currentDate: string;
}

export function WorkoutView({ currentDate }: WorkoutViewProps) {
  const queryClient = useQueryClient();
  const [summary, setSummary] = useState<WorkoutFinishSummaryDto | null>(null);
  const [addingExercise, setAddingExercise] = useState(false);
  const [exName, setExName] = useState('');
  const [exMuscle, setExMuscle] = useState('Chest');
  const [exType, setExType] = useState<ExerciseType>('weighted');
  const [exRest, setExRest] = useState('90');

  const overviewQuery = useQuery({
    queryKey: ['workouts-overview'],
    queryFn: api.getWorkoutsOverview,
  });

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: api.getSettings,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['workouts-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['today'] });
    void queryClient.invalidateQueries({ queryKey: ['insights'] });
  };

  const startMutation = useMutation({
    mutationFn: api.startWorkout,
    onSuccess: invalidateAll,
  });

  const createExerciseMutation = useMutation({
    mutationFn: api.createExercise,
    onSuccess: invalidateAll,
  });

  const data = overviewQuery.data;
  const weightUnit = settingsQuery.data?.settings.weightUnit ?? 'kg';

  if (overviewQuery.isLoading || !data) {
    return (
      <div className="p-6 max-w-5xl mx-auto space-y-3">
        <div className="h-24 rounded-2xl well animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="h-40 rounded-2xl well animate-pulse" />
          <div className="h-40 rounded-2xl well animate-pulse" />
          <div className="h-40 rounded-2xl well animate-pulse" />
        </div>
      </div>
    );
  }

  // If an in-progress workout exists, open the focused single-column gym rail immediately
  if (data.activeWorkout) {
    return (
      <div className="p-4 sm:p-6">
        <ActiveWorkoutSession
          workout={data.activeWorkout}
          exercises={data.exercises}
          ghosts={data.ghosts}
          weightUnit={weightUnit}
          onFinished={(s) => {
            setSummary(s);
            invalidateAll();
          }}
          onDiscarded={invalidateAll}
          onRefresh={invalidateAll}
        />
      </div>
    );
  }

  const exerciseMap = new Map(data.exercises.map((e) => [e.id, e]));

  const handleCreateExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exName.trim()) return;
    await createExerciseMutation.mutateAsync({
      name: exName.trim(),
      muscleGroup: exMuscle.trim() || 'Other',
      type: exType,
      defaultRestSec: Math.max(15, Number.parseInt(exRest, 10) || 90),
    });
    setExName('');
    setAddingExercise(false);
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
            Training · Offline-Safe Gym Logger
          </p>
          <h1 className="os-display text-xl mt-0.5">Workout Tracker</h1>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setAddingExercise((v) => !v)}
            className="os-snap px-3 py-1.5 well cursor-pointer flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Exercise</span>
          </button>
          <button
            type="button"
            disabled={startMutation.isPending}
            onClick={() => startMutation.mutate({ date: currentDate, templateId: null })}
            className="os-snap chrome-btn px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Start Blank Workout</span>
          </button>
        </div>
      </div>

      {/* Post-Workout PR Summary Banner */}
      {summary && (
        <ObsidianTile liveEdge className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4" style={{ color: 'var(--os-shine-bright)' }} />
              <h2 className="os-display text-sm">Session Complete · Training Habit Auto-Logged</h2>
            </div>
            <button
              type="button"
              onClick={() => setSummary(null)}
              className="os-mono text-xs px-2 py-0.5 well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Dismiss
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Duration</div>
              <div className="os-display os-mono text-lg mt-0.5">{summary.durationMins}m</div>
            </div>
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Sets</div>
              <div className="os-display os-mono text-lg mt-0.5">{summary.totalSets}</div>
            </div>
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Volume</div>
              <div className="os-display os-mono text-lg mt-0.5">
                {summary.totalVolumeKg.toLocaleString()} {weightUnit}
              </div>
            </div>
          </div>

          {summary.prsHit.length > 0 && (
            <div className="space-y-1.5 text-xs">
              <div className="os-mono uppercase tracking-wider" style={{ color: 'var(--os-shine-bright)' }}>
                New Personal Records ({summary.prsHit.length})
              </div>
              {summary.prsHit.map((pr) => (
                <div
                  key={pr.setId}
                  className="flex items-center justify-between px-3 py-2 well"
                  style={{ borderColor: 'var(--os-shine-rim)' }}
                >
                  <span className="font-medium">
                    {pr.exerciseName} — {pr.weightKg != null ? `${pr.weightKg}kg × ` : ''}
                    {pr.reps ?? pr.durationSec}
                    {pr.durationSec ? 's' : ''}
                  </span>
                  <div className="flex gap-1 os-mono uppercase">
                    {pr.prTypes.map((t) => (
                      <span
                        key={t}
                        className="px-1.5 py-0.5 rounded"
                        style={{
                          background: 'var(--os-shine-soft)',
                          color: 'var(--os-shine-bright)',
                          border: '1px solid var(--os-shine-rim)',
                        }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </ObsidianTile>
      )}

      {/* New Exercise Form */}
      {addingExercise && (
        <ObsidianTile liveEdge className="p-4">
          <form onSubmit={handleCreateExercise} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
            <input
              value={exName}
              onChange={(e) => setExName(e.target.value)}
              placeholder="Exercise name (e.g., Bulgarian Split Squat)"
              className="sm:col-span-4 px-3 py-2 well bg-transparent focus:outline-none"
              autoFocus
            />
            <input
              value={exMuscle}
              onChange={(e) => setExMuscle(e.target.value)}
              placeholder="Muscle group"
              className="sm:col-span-2 px-3 py-2 well bg-transparent focus:outline-none"
            />
            <select
              value={exType}
              onChange={(e) => setExType(e.target.value as ExerciseType)}
              className="sm:col-span-3 px-2.5 py-2 well"
              style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
            >
              <option value="weighted">Weighted</option>
              <option value="weighted_bw">Weighted Bodyweight (+/-)</option>
              <option value="bodyweight">Bodyweight</option>
              <option value="timed">Timed (sec)</option>
            </select>
            <input
              type="number"
              value={exRest}
              onChange={(e) => setExRest(e.target.value)}
              placeholder="Rest (s)"
              className="sm:col-span-1 px-2 py-2 well bg-transparent os-mono"
            />
            <button type="submit" className="sm:col-span-2 os-snap chrome-btn px-3 py-2 rounded-lg font-semibold cursor-pointer">
              Save
            </button>
          </form>
        </ObsidianTile>
      )}

      {/* One-Tap Start from Template Bento Cards */}
      <div className="space-y-2.5">
        <div className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
          Start From Template
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {data.templates.map((tpl) => (
            <ObsidianTile key={tpl.id} className="p-4 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Dumbbell className="w-4 h-4" style={{ color: 'var(--os-shine-bright)' }} />
                    <h2 className="os-display text-base">{tpl.name}</h2>
                  </div>
                  <span className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
                    {tpl.lastPerformed ? `Last ${tpl.lastPerformed.slice(5)}` : 'Ready'}
                  </span>
                </div>
                <ul className="space-y-1 text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                  {tpl.exercisesJson.map((entry, idx) => {
                    const ex = exerciseMap.get(entry.exercise_id);
                    return (
                      <li key={`${entry.exercise_id}-${idx}`} className="flex items-center justify-between">
                        <span className="truncate">{ex?.name ?? 'Exercise'}</span>
                        <span className="os-mono shrink-0" style={{ color: 'var(--os-ink-dim)' }}>
                          {entry.default_sets} sets
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <button
                type="button"
                disabled={startMutation.isPending}
                onClick={() => startMutation.mutate({ date: currentDate, templateId: tpl.id })}
                className="os-snap chrome-btn w-full py-2 rounded-lg text-xs font-semibold cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start {tpl.name}</span>
              </button>
            </ObsidianTile>
          ))}
        </div>
      </div>

      {/* Recent Completed Sessions */}
      <div className="space-y-2.5">
        <div className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
          Recent Sessions ({data.recentSessions.length})
        </div>
        {data.recentSessions.length === 0 ? (
          <ObsidianTile className="p-6 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
            No completed sessions yet — tap a template above to log your first workout.
          </ObsidianTile>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.recentSessions.map((s) => (
              <ObsidianTile key={s.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="os-display text-sm">{s.templateName}</span>
                    {s.prCount > 0 && (
                      <span
                        className="os-mono px-1.5 py-0.5 rounded-full"
                        style={{
                          background: 'var(--os-shine-soft)',
                          color: 'var(--os-shine-bright)',
                          border: '1px solid var(--os-shine-rim)',
                        }}
                      >
                        {s.prCount} PR
                      </span>
                    )}
                  </div>
                  <div className="os-mono" style={{ color: 'var(--os-ink-muted)' }}>
                    {s.date} · {s.durationMins ?? '—'}m · {s.setCount} sets
                  </div>
                </div>
                <div className="text-right os-mono shrink-0">
                  <div className="text-sm font-semibold">
                    {s.totalVolumeKg.toLocaleString()} {weightUnit}
                  </div>
                  <div style={{ color: 'var(--os-ink-dim)' }}>volume</div>
                </div>
              </ObsidianTile>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
