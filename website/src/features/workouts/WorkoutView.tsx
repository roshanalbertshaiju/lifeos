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
      <div className="p-4 sm:p-6 lg:p-7 max-w-6xl mx-auto space-y-4">
        <div className="h-20 rounded-2xl well animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-44 rounded-2xl well animate-pulse" />
          <div className="h-44 rounded-2xl well animate-pulse" />
          <div className="h-44 rounded-2xl well animate-pulse" />
        </div>
      </div>
    );
  }

  // If an in-progress workout exists, open the focused single-column gym rail immediately
  if (data.activeWorkout) {
    return (
      <div className="p-4 sm:p-6 lg:p-7">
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
    <div className="p-4 sm:p-6 lg:p-7 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
            Training · Offline-Safe Gym Logger
          </p>
          <h1 className="os-display text-xl mt-0.5" style={{ color: 'var(--os-ink)' }}>
            Workout Tracker
          </h1>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setAddingExercise((v) => !v)}
            className="os-snap px-3 py-2 well well-interactive cursor-pointer flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Exercise</span>
          </button>
          <button
            type="button"
            disabled={startMutation.isPending}
            onClick={() => startMutation.mutate({ date: currentDate, templateId: null })}
            className="os-snap chrome-btn px-3.5 py-2 rounded-[10px] font-semibold cursor-pointer flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Start Blank Workout</span>
          </button>
        </div>
      </div>

      {/* Post-Workout PR Summary Banner */}
      {summary && (
        <ObsidianTile variant="raised" className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-4 h-4" style={{ color: 'var(--os-ink)' }} />
              <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
                Session Complete · Training Habit Auto-Logged
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setSummary(null)}
              className="os-snap os-mono text-[11px] px-2.5 py-1 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Dismiss
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="p-3.5 well">
              <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-muted)' }}>
                Duration
              </div>
              <div className="os-display os-mono text-xl mt-1">{summary.durationMins}m</div>
            </div>
            <div className="p-3.5 well">
              <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-muted)' }}>
                Sets
              </div>
              <div className="os-display os-mono text-xl mt-1">{summary.totalSets}</div>
            </div>
            <div className="p-3.5 well">
              <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-muted)' }}>
                Volume
              </div>
              <div className="os-display os-mono text-xl mt-1">
                {summary.totalVolumeKg.toLocaleString()} {weightUnit}
              </div>
            </div>
          </div>

          {summary.prsHit.length > 0 && (
            <div className="space-y-2 text-xs">
              <div
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                New Personal Records ({summary.prsHit.length})
              </div>
              {summary.prsHit.map((pr) => (
                <div
                  key={pr.setId}
                  className="flex items-center justify-between px-3.5 py-2.5 well"
                  style={{ borderColor: 'var(--os-border-strong)' }}
                >
                  <span className="text-[13px] font-medium" style={{ color: 'var(--os-ink)' }}>
                    {pr.exerciseName} — {pr.weightKg != null ? `${pr.weightKg}kg × ` : ''}
                    {pr.reps ?? pr.durationSec}
                    {pr.durationSec ? 's' : ''}
                  </span>
                  <div className="flex gap-1.5 os-mono text-[10px] uppercase">
                    {pr.prTypes.map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-full well"
                        style={{
                          color: 'var(--os-ink)',
                          borderColor: 'var(--os-border-strong)',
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
        <ObsidianTile variant="raised" className="p-5">
          <form onSubmit={handleCreateExercise} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
            <input
              value={exName}
              onChange={(e) => setExName(e.target.value)}
              placeholder="Exercise name (e.g., Bulgarian Split Squat)"
              className="sm:col-span-4 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
              autoFocus
            />
            <input
              value={exMuscle}
              onChange={(e) => setExMuscle(e.target.value)}
              placeholder="Muscle group"
              className="sm:col-span-2 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
            />
            <select
              value={exType}
              onChange={(e) => setExType(e.target.value as ExerciseType)}
              className="sm:col-span-3 px-2.5 py-2 well well-interactive focus:outline-none"
              style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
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
              className="sm:col-span-1 px-2.5 py-2 well well-interactive bg-transparent os-mono focus:outline-none"
            />
            <button type="submit" className="sm:col-span-2 os-snap chrome-btn px-3 py-2 rounded-[10px] font-semibold cursor-pointer">
              Save
            </button>
          </form>
        </ObsidianTile>
      )}

      {/* One-Tap Start from Template Bento Cards */}
      <div className="space-y-3">
        <div className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
          Start From Template
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data.templates.map((tpl) => (
            <ObsidianTile key={tpl.id} className="p-5 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Dumbbell className="w-4 h-4" style={{ color: 'var(--os-ink-secondary)' }} />
                    <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
                      {tpl.name}
                    </h2>
                  </div>
                  <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
                    {tpl.lastPerformed ? `Last ${tpl.lastPerformed.slice(5)}` : 'Ready'}
                  </span>
                </div>
                <ul className="space-y-1.5 text-[13px]" style={{ color: 'var(--os-ink-muted)' }}>
                  {tpl.exercisesJson.map((entry, idx) => {
                    const ex = exerciseMap.get(entry.exercise_id);
                    return (
                      <li key={`${entry.exercise_id}-${idx}`} className="flex items-center justify-between gap-2">
                        <span className="truncate">{ex?.name ?? 'Exercise'}</span>
                        <span className="os-mono text-[11px] shrink-0" style={{ color: 'var(--os-ink-dim)' }}>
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
                className="os-snap shadow-item w-full py-2.5 text-xs font-semibold cursor-pointer flex items-center justify-center gap-2"
                style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start {tpl.name}</span>
              </button>
            </ObsidianTile>
          ))}
        </div>
      </div>

      {/* Recent Completed Sessions */}
      <div className="space-y-3">
        <div className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
          Recent Sessions ({data.recentSessions.length})
        </div>
        {data.recentSessions.length === 0 ? (
          <ObsidianTile variant="quiet" className="p-8 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
            No completed sessions yet — tap a template above to log your first workout.
          </ObsidianTile>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.recentSessions.map((s) => (
              <ObsidianTile key={s.id} variant="quiet" className="p-4 flex items-center justify-between gap-3 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="os-display text-[14px]" style={{ color: 'var(--os-ink)' }}>
                      {s.templateName}
                    </span>
                    {s.prCount > 0 && (
                      <span
                        className="os-mono text-[10px] px-2 py-0.5 rounded-full well"
                        style={{
                          color: 'var(--os-ink)',
                          borderColor: 'var(--os-border-strong)',
                        }}
                      >
                        {s.prCount} PR
                      </span>
                    )}
                  </div>
                  <div className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
                    {s.date} · {s.durationMins ?? '—'}m · {s.setCount} sets
                  </div>
                </div>
                <div className="text-right os-mono shrink-0">
                  <div className="text-[15px] font-semibold" style={{ color: 'var(--os-ink)' }}>
                    {s.totalVolumeKg.toLocaleString()} {weightUnit}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
                    volume
                  </div>
                </div>
              </ObsidianTile>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
