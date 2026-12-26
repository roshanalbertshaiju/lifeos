import { Hono } from 'hono';
import { and, asc, desc, eq, gte, lt, lte } from 'drizzle-orm';
import {
  addDays,
  calculateEpley1RM,
  calculateSleepMinutes,
  computeEffectiveLoadKg,
  computeRollingAverage,
  dailyLogs,
  exercises,
  focusSessions,
  getIsoWeekday,
  getIsoWeekKey,
  getLogicalDate,
  getLogicalDateFromUtcTimestamp,
  getLogicalDayUtcBounds,
  habitLogs,
  habits,
  tasks,
  vaultNotes,
  workouts,
  workoutSets,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const insightsRoutes = new Hono<{ Variables: AuthVariables }>();

function buildDateRange(fromDate: string, days: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    out.push(addDays(fromDate, i));
  }
  return out;
}

/** Converts UTC timestamp into wrapped decimal hour for bedtime drift (e.g., 23:30 -> 23.5, 00:45 -> 24.75). */
function toBedtimeHour(d: Date): number {
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return h < 12 ? Math.round((h + 24) * 100) / 100 : Math.round(h * 100) / 100;
}

function toWakeHour(d: Date): number {
  return Math.round((d.getUTCHours() + d.getUTCMinutes() / 60) * 100) / 100;
}

insightsRoutes.get('/insights', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const settings = await getOrCreateSettings(userId);
  const today = getLogicalDate(new Date(), settings.dayResetHour);

  const rawRange = (c.req.query('range') || '30d').toLowerCase();
  const rangeParam = rawRange === '7d' || rawRange === '90d' ? rawRange : '30d';
  const rangeDays = rangeParam === '7d' ? 7 : rangeParam === '90d' ? 90 : 30;
  const fromDate = addDays(today, -(rangeDays - 1));
  const dates = buildDateRange(fromDate, rangeDays);
  const thirtyDaysAgo = addDays(today, -29);
  const habitLogsFrom = fromDate < thirtyDaysAgo ? fromDate : thirtyDaysAgo;
  const { start: focusStart } = getLogicalDayUtcBounds(fromDate, settings.dayResetHour);
  const { end: focusEnd } = getLogicalDayUtcBounds(today, settings.dayResetHour);

  // Week window for Automated Weekly Review (last 7 days ending today)
  const weekFrom = addDays(today, -6);

  const [
    logRows,
    focusRows,
    habitRows,
    habitLogRows,
    exerciseRows,
    workoutRows,
    setRows,
    taskRows,
    pinnedVault,
  ] = await Promise.all([
    db
      .select({
        date: dailyLogs.date,
        sleepStart: dailyLogs.sleepStart,
        sleepEnd: dailyLogs.sleepEnd,
        sleepQuality: dailyLogs.sleepQuality,
        phoneMinsManual: dailyLogs.phoneMinsManual,
        waterMl: dailyLogs.waterMl,
        bodyweightKg: dailyLogs.bodyweightKg,
        reflectionWin: dailyLogs.reflectionWin,
        reflectionBlocker: dailyLogs.reflectionBlocker,
        reflectionNext: dailyLogs.reflectionNext,
      })
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), gte(dailyLogs.date, fromDate), lte(dailyLogs.date, today)))
      .orderBy(asc(dailyLogs.date)),
    db
      .select({
        startedAt: focusSessions.startedAt,
        durationMins: focusSessions.durationMins,
      })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, focusStart),
          lt(focusSessions.startedAt, focusEnd),
        ),
      ),
    db
      .select({
        id: habits.id,
        name: habits.name,
        groupName: habits.groupName,
        scheduleDays: habits.scheduleDays,
      })
      .from(habits)
      .where(and(eq(habits.userId, userId), eq(habits.active, true)))
      .orderBy(asc(habits.position)),
    db
      .select({
        habitId: habitLogs.habitId,
        date: habitLogs.date,
        completed: habitLogs.completed,
      })
      .from(habitLogs)
      .where(and(eq(habitLogs.userId, userId), gte(habitLogs.date, habitLogsFrom), lte(habitLogs.date, today))),
    db
      .select({
        id: exercises.id,
        name: exercises.name,
        muscleGroup: exercises.muscleGroup,
        type: exercises.type,
      })
      .from(exercises)
      .where(and(eq(exercises.userId, userId), eq(exercises.archived, false)))
      .orderBy(asc(exercises.name)),
    db
      .select({
        id: workouts.id,
        date: workouts.date,
        bodyweightKg: workouts.bodyweightKg,
      })
      .from(workouts)
      .where(and(eq(workouts.userId, userId), eq(workouts.status, 'completed')))
      .orderBy(asc(workouts.date), asc(workouts.startedAt)),
    db
      .select({
        workoutId: workoutSets.workoutId,
        exerciseId: workoutSets.exerciseId,
        weightKg: workoutSets.weightKg,
        reps: workoutSets.reps,
        tag: workoutSets.tag,
        isPr: workoutSets.isPr,
      })
      .from(workoutSets)
      .where(and(eq(workoutSets.userId, userId), eq(workoutSets.completed, true))),
    db
      .select({
        status: tasks.status,
        completedAt: tasks.completedAt,
        rolloverCount: tasks.rolloverCount,
      })
      .from(tasks)
      .where(eq(tasks.userId, userId)),
    db
      .select({
        id: vaultNotes.id,
        title: vaultNotes.title,
        tags: vaultNotes.tags,
      })
      .from(vaultNotes)
      .where(and(eq(vaultNotes.userId, userId), eq(vaultNotes.pinned, true)))
      .orderBy(desc(vaultNotes.updatedAt))
      .limit(5),
  ]);

  const logByDate = new Map(logRows.map((l) => [l.date, l]));
  const screenByDate = new Map(
    logRows.map((l) => [l.date, { date: l.date, totalMins: l.phoneMinsManual, source: 'manual' as const }]),
  );

  // Aggregate focus minutes by logical date
  const focusMinsByDate = new Map<string, number>();
  for (const f of focusRows) {
    const d = getLogicalDateFromUtcTimestamp(f.startedAt, settings.dayResetHour);
    focusMinsByDate.set(d, (focusMinsByDate.get(d) ?? 0) + f.durationMins);
  }

  // 1. Sleep Duration & Consistency
  const sleepSeries = dates.map((d) => {
    const log = logByDate.get(d);
    const mins = calculateSleepMinutes(log?.sleepStart?.toISOString(), log?.sleepEnd?.toISOString());
    return {
      date: d,
      hours: mins != null ? Math.round((mins / 60) * 100) / 100 : null,
      quality: log?.sleepQuality ?? null,
      bedtimeHour: log?.sleepStart ? toBedtimeHour(log.sleepStart) : null,
      wakeHour: log?.sleepEnd ? toWakeHour(log.sleepEnd) : null,
    };
  });

  const validSleepHours = sleepSeries.map((s) => s.hours).filter((v): v is number => v !== null);
  const avgSleepHours =
    validSleepHours.length > 0
      ? Math.round((validSleepHours.reduce((a, b) => a + b, 0) / validSleepHours.length) * 100) / 100
      : null;

  const validBedtimes = sleepSeries.map((s) => s.bedtimeHour).filter((v): v is number => v !== null);
  let bedtimeDriftMins: number | null = null;
  if (validBedtimes.length >= 2) {
    const mean = validBedtimes.reduce((a, b) => a + b, 0) / validBedtimes.length;
    const avgAbsDev = validBedtimes.reduce((a, b) => a + Math.abs(b - mean), 0) / validBedtimes.length;
    bedtimeDriftMins = Math.round(avgAbsDev * 60);
  }

  // 2. Phone Use vs Deep Work (via screenTimeResolver — Phase 2 ready!)
  const phoneVsFocusSeries = dates.map((d) => {
    const screen = screenByDate.get(d);
    const focusMins = focusMinsByDate.get(d) ?? 0;
    return {
      date: d,
      phoneHours: screen?.totalMins != null ? Math.round((screen.totalMins / 60) * 100) / 100 : null,
      deepWorkHours: Math.round((focusMins / 60) * 100) / 100,
      source: screen?.source ?? 'manual',
    };
  });

  // 3. Habit Consistency Heatmap + Per-Habit 7D/30D %
  const habitLogKey = new Map(habitLogRows.map((l) => [`${l.habitId}:${l.date}`, l]));

  const heatmap = dates.map((d) => {
    const wd = getIsoWeekday(d);
    const scheduled = habitRows.filter((h) => h.scheduleDays.includes(wd));
    const completed = scheduled.filter((h) => habitLogKey.get(`${h.id}:${d}`)?.completed).length;
    const ratio = scheduled.length > 0 ? completed / scheduled.length : 0;
    const level = ratio === 0 ? 0 : ratio < 0.4 ? 1 : ratio < 0.7 ? 2 : ratio < 0.95 ? 3 : 4;
    return { date: d, completed, total: scheduled.length, pct: Math.round(ratio * 100), level };
  });

  const last7Dates = buildDateRange(weekFrom, 7);
  const last30Dates = buildDateRange(addDays(today, -29), 30);

  const habitBreakdown = habitRows.map((h) => {
    const calcPct = (windowDates: string[]) => {
      const sched = windowDates.filter((d) => h.scheduleDays.includes(getIsoWeekday(d)));
      if (sched.length === 0) return 0;
      const done = sched.filter((d) => habitLogKey.get(`${h.id}:${d}`)?.completed).length;
      return Math.round((done / sched.length) * 100);
    };
    return {
      id: h.id,
      name: h.name,
      groupName: h.groupName,
      pct7d: calcPct(last7Dates),
      pct30d: calcPct(last30Dates),
    };
  });

  // 4. Strength Progression & Bodyweight Trend (7-day rolling avg)
  const bodyweightRaw = dates.map((d) => ({
    date: d,
    value: logByDate.get(d)?.bodyweightKg != null ? Number(logByDate.get(d)!.bodyweightKg) : null,
  }));
  const bodyweightSeries = computeRollingAverage(bodyweightRaw, 7);

  // Hydration series & stats
  const waterTargetMl = settings.waterTargetMl ?? 2500;
  const hydrationSeries = dates.map((d) => ({
    date: d,
    waterMl: logByDate.get(d)?.waterMl ?? null,
  }));
  const loggedWater = hydrationSeries
    .map((h) => h.waterMl)
    .filter((v): v is number => v !== null && v > 0);
  const avgWaterMl =
    loggedWater.length > 0
      ? Math.round(loggedWater.reduce((a, b) => a + b, 0) / loggedWater.length)
      : null;
  const waterGoalHitDays = loggedWater.filter((v) => v >= waterTargetMl).length;

  // Pick requested exercise or first non-timed exercise that actually has logged sets
  const nonTimedExerciseIds = new Set(exerciseRows.filter((e) => e.type !== 'timed').map((e) => e.id));
  const exerciseIdsWithSets = new Set(
    setRows
      .filter((s) => s.tag !== 'warmup' && nonTimedExerciseIds.has(s.exerciseId))
      .map((s) => s.exerciseId),
  );
  const requestedExerciseId = c.req.query('exerciseId');
  const selectedExercise =
    exerciseRows.find((e) => e.id === requestedExerciseId) ??
    exerciseRows.find((e) => exerciseIdsWithSets.has(e.id)) ??
    exerciseRows[0] ??
    null;

  const strengthSeries: Array<{
    date: string;
    est1RmKg: number;
    topWeightKg: number;
    topReps: number;
    isPr: boolean;
  }> = [];

  if (selectedExercise) {
    const workoutById = new Map(workoutRows.map((w) => [w.id, w]));
    const byWorkout = new Map<string, typeof setRows>();
    for (const s of setRows) {
      if (s.exerciseId !== selectedExercise.id || s.tag === 'warmup') continue;
      if (!workoutById.has(s.workoutId)) continue;
      const arr = byWorkout.get(s.workoutId) ?? [];
      arr.push(s);
      byWorkout.set(s.workoutId, arr);
    }

    for (const w of workoutRows) {
      const wSets = byWorkout.get(w.id);
      if (!wSets || wSets.length === 0) continue;
      if (w.date < fromDate) continue;
      const bw = w.bodyweightKg != null ? Number(w.bodyweightKg) : 0;
      let best1Rm = 0;
      let topLoad = 0;
      let topReps = 0;
      let anyPr = false;
      for (const s of wSets) {
        if (s.isPr) anyPr = true;
        const load = computeEffectiveLoadKg(
          selectedExercise.type,
          s.weightKg != null ? Number(s.weightKg) : 0,
          bw,
        );
        const reps = s.reps ?? 0;
        const est = calculateEpley1RM(load, reps);
        if (est >= best1Rm) {
          best1Rm = est;
          topLoad = Math.round(load * 10) / 10;
          topReps = reps;
        }
      }
      if (best1Rm > 0) {
        strengthSeries.push({
          date: w.date,
          est1RmKg: best1Rm,
          topWeightKg: topLoad,
          topReps,
          isPr: anyPr,
        });
      }
    }
  }

  // 5. Automated Weekly Review Rollup
  const weekHeatmap = heatmap.filter((h) => h.date >= weekFrom);
  const weekHabitScheduled = weekHeatmap.reduce((a, b) => a + b.total, 0);
  const weekHabitDone = weekHeatmap.reduce((a, b) => a + b.completed, 0);
  const weekHabitPct =
    weekHabitScheduled > 0 ? Math.round((weekHabitDone / weekHabitScheduled) * 100) : 0;

  const weekFocusMins = last7Dates.reduce((a, d) => a + (focusMinsByDate.get(d) ?? 0), 0);
  const weekWorkouts = workoutRows.filter((w) => w.date >= weekFrom && w.date <= today);
  const weekWorkoutIds = new Set(weekWorkouts.map((w) => w.id));
  const weekPrCount = setRows.filter((s) => weekWorkoutIds.has(s.workoutId) && s.isPr).length;

  const weekTasksCompleted = taskRows.filter(
    (t) =>
      t.status === 'done' &&
      t.completedAt &&
      getLogicalDate(t.completedAt, settings.dayResetHour) >= weekFrom,
  ).length;
  const weekTasksRolledOver = taskRows.filter(
    (t) => t.status === 'todo' && t.rolloverCount > 0,
  ).length;

  const weekReflections = logRows
    .filter((l) => l.date >= weekFrom && (l.reflectionWin || l.reflectionBlocker || l.reflectionNext))
    .map((l) => ({
      date: l.date,
      win: l.reflectionWin,
      blocker: l.reflectionBlocker,
      next: l.reflectionNext,
    }))
    .reverse();

  return c.json({
    range: rangeParam,
    fromDate,
    toDate: today,
    sleep: {
      avgHours: avgSleepHours,
      bedtimeDriftMins,
      series: sleepSeries,
    },
    phoneVsFocus: {
      source: 'manual' as const,
      series: phoneVsFocusSeries,
    },
    habits: {
      heatmap,
      breakdown: habitBreakdown,
    },
    strength: {
      selectedExerciseId: selectedExercise?.id ?? null,
      selectedExerciseName: selectedExercise?.name ?? null,
      exercises: exerciseRows.map((e) => ({
        id: e.id,
        name: e.name,
        muscleGroup: e.muscleGroup,
        hasData: exerciseIdsWithSets.has(e.id),
      })),
      series: strengthSeries,
    },
    bodyweight: {
      series: bodyweightSeries,
    },
    hydration: {
      targetMl: waterTargetMl,
      avgMl: avgWaterMl,
      goalHitDays: waterGoalHitDays,
      series: hydrationSeries,
    },
    weeklyReview: {
      weekKey: getIsoWeekKey(today),
      fromDate: weekFrom,
      toDate: today,
      habitCompletionPct: weekHabitPct,
      tasksCompleted: weekTasksCompleted,
      tasksRolledOver: weekTasksRolledOver,
      deepWorkHours: Math.round((weekFocusMins / 60) * 10) / 10,
      workoutsCompleted: weekWorkouts.length,
      prsHit: weekPrCount,
      reflections: weekReflections,
      pinnedNotes: pinnedVault.map((n) => ({
        id: n.id,
        title: n.title,
        tags: n.tags,
      })),
    },
  });
});
