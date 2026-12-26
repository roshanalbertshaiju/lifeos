import { Hono } from 'hono';
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, ne } from 'drizzle-orm';
import {
  addDays,
  calculateSleepMinutes,
  computeDailyScore,
  computeDayTier,
  computeEffectiveLoadKg,
  computeMomentumStats,
  dailyLogs,
  exercises,
  focusSessions,
  getIsoWeekday,
  getLogicalDate,
  getLogicalDateFromUtcTimestamp,
  getLogicalDayUtcBounds,
  getMonthKey,
  habitLogs,
  habits,
  isoDateSchema,
  isoMonthSchema,
  projects,
  tasks,
  workouts,
  workoutSets,
  workoutTemplates,
  type DayTier,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const calendarRoutes = new Hono<{ Variables: AuthVariables }>();

function buildMonthDates(monthKey: string): string[] {
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    out.push(`${monthKey}-${String(d).padStart(2, '0')}`);
  }
  return out;
}

function buildDateList(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  let cursor = fromDate;
  for (let i = 0; i < 400 && cursor <= toDate; i++) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

export interface ComputedDaySummary {
  date: string;
  score: number;
  tier: DayTier;
  top3Done: number;
  top3Total: number;
  habitsDone: number;
  habitsTotal: number;
  waterMl: number | null;
  waterTargetMl: number;
  waterHit: boolean;
  sleepMins: number | null;
  sleepQuality: number | null;
  focusMins: number;
  phoneMins: number | null;
  workoutCount: number;
  prCount: number;
  shutdownDone: boolean;
}

/**
 * Batch-computes daily scores & tiers across [fromDate..toDate] in one parallel query set.
 */
export async function computeRangeDaySummaries(
  userId: string,
  fromDate: string,
  toDate: string,
  waterTargetMl: number,
  dayResetHour = 4,
): Promise<Map<string, ComputedDaySummary>> {
  const db = getDb();
  const { start: focusStart } = getLogicalDayUtcBounds(fromDate, dayResetHour);
  const { end: focusEnd } = getLogicalDayUtcBounds(toDate, dayResetHour);

  const [logRows, activeHabits, habitLogRows, top3Rows, focusRows, workoutRows] =
    await Promise.all([
      db
        .select({
          date: dailyLogs.date,
          sleepStart: dailyLogs.sleepStart,
          sleepEnd: dailyLogs.sleepEnd,
          sleepQuality: dailyLogs.sleepQuality,
          phoneMinsManual: dailyLogs.phoneMinsManual,
          waterMl: dailyLogs.waterMl,
          shutdownDone: dailyLogs.shutdownDone,
        })
        .from(dailyLogs)
        .where(
          and(eq(dailyLogs.userId, userId), gte(dailyLogs.date, fromDate), lte(dailyLogs.date, toDate)),
        ),
      db
        .select({
          id: habits.id,
          scheduleDays: habits.scheduleDays,
        })
        .from(habits)
        .where(and(eq(habits.userId, userId), eq(habits.active, true))),
      db
        .select({
          habitId: habitLogs.habitId,
          date: habitLogs.date,
          completed: habitLogs.completed,
        })
        .from(habitLogs)
        .where(
          and(
            eq(habitLogs.userId, userId),
            gte(habitLogs.date, fromDate),
            lte(habitLogs.date, toDate),
          ),
        ),
      db
        .select({
          scheduledDate: tasks.scheduledDate,
          status: tasks.status,
        })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.isTop3, true),
            ne(tasks.status, 'dropped'),
            gte(tasks.scheduledDate, fromDate),
            lte(tasks.scheduledDate, toDate),
          ),
        ),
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
          id: workouts.id,
          date: workouts.date,
        })
        .from(workouts)
        .where(
          and(
            eq(workouts.userId, userId),
            eq(workouts.status, 'completed'),
            gte(workouts.date, fromDate),
            lte(workouts.date, toDate),
          ),
        ),
    ]);

  const workoutIds = workoutRows.map((w) => w.id);
  const prSetRows =
    workoutIds.length > 0
      ? await db
          .select({ workoutId: workoutSets.workoutId })
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.userId, userId),
              inArray(workoutSets.workoutId, workoutIds),
              eq(workoutSets.completed, true),
              eq(workoutSets.isPr, true),
            ),
          )
      : [];

  const logByDate = new Map(logRows.map((r) => [r.date, r]));

  const completedHabitsByDate = new Map<string, Set<string>>();
  for (const l of habitLogRows) {
    if (!l.completed) continue;
    let set = completedHabitsByDate.get(l.date);
    if (!set) {
      set = new Set();
      completedHabitsByDate.set(l.date, set);
    }
    set.add(l.habitId);
  }

  const top3ByDate = new Map<string, { done: number; total: number }>();
  for (const t of top3Rows) {
    if (!t.scheduledDate) continue;
    const cur = top3ByDate.get(t.scheduledDate) ?? { done: 0, total: 0 };
    cur.total++;
    if (t.status === 'done') cur.done++;
    top3ByDate.set(t.scheduledDate, cur);
  }

  const focusByDate = new Map<string, number>();
  for (const f of focusRows) {
    const d = getLogicalDateFromUtcTimestamp(f.startedAt, dayResetHour);
    focusByDate.set(d, (focusByDate.get(d) ?? 0) + f.durationMins);
  }

  const prCountByWorkout = new Map<string, number>();
  for (const s of prSetRows) {
    prCountByWorkout.set(s.workoutId, (prCountByWorkout.get(s.workoutId) ?? 0) + 1);
  }

  const workoutByDate = new Map<string, { count: number; prs: number }>();
  for (const w of workoutRows) {
    const cur = workoutByDate.get(w.date) ?? { count: 0, prs: 0 };
    cur.count++;
    cur.prs += prCountByWorkout.get(w.id) ?? 0;
    workoutByDate.set(w.date, cur);
  }

  const out = new Map<string, ComputedDaySummary>();
  const dates = buildDateList(fromDate, toDate);

  for (const date of dates) {
    const log = logByDate.get(date);
    const weekday = getIsoWeekday(date);
    const scheduledHabits = activeHabits.filter((h) => h.scheduleDays.includes(weekday));
    const completedSet = completedHabitsByDate.get(date);
    const habitsDone = scheduledHabits.filter((h) => completedSet?.has(h.id)).length;
    const habitsTotal = scheduledHabits.length;

    const t3 = top3ByDate.get(date) ?? { done: 0, total: 0 };
    const top3Total = Math.min(3, t3.total);
    const top3Done = Math.min(top3Total, t3.done);

    const sleepMins = calculateSleepMinutes(
      log?.sleepStart?.toISOString() ?? null,
      log?.sleepEnd?.toISOString() ?? null,
    );
    const sleepLogged = sleepMins != null && sleepMins > 0;
    const waterMl = log?.waterMl ?? null;
    const waterHit = (waterMl ?? 0) >= waterTargetMl && waterTargetMl > 0;
    const focusMins = focusByDate.get(date) ?? 0;
    const workout = workoutByDate.get(date) ?? { count: 0, prs: 0 };
    const shutdownDone = Boolean(log?.shutdownDone);

    const scoreInput = {
      top3Done,
      top3Total,
      habitsDone,
      habitsTotal,
      sleepLogged,
      waterMl: waterMl ?? 0,
      waterTargetMl,
      shutdownDone,
      focusMins,
      workoutCompleted: workout.count > 0,
    };

    const score = computeDailyScore(scoreInput);
    const tier = computeDayTier(scoreInput, score);

    out.set(date, {
      date,
      score,
      tier,
      top3Done,
      top3Total,
      habitsDone,
      habitsTotal,
      waterMl,
      waterTargetMl,
      waterHit,
      sleepMins,
      sleepQuality: log?.sleepQuality ?? null,
      focusMins,
      phoneMins: log?.phoneMinsManual ?? null,
      workoutCount: workout.count,
      prCount: workout.prs,
      shutdownDone,
    });
  }

  return out;
}

calendarRoutes.get('/calendar', async (c) => {
  const userId = c.get('userId');
  const settings = await getOrCreateSettings(userId);
  const logicalToday = getLogicalDate(new Date(), settings.dayResetHour);
  const yesterday = addDays(logicalToday, -1);
  const waterTargetMl = settings.waterTargetMl ?? 2500;

  const rawMonth = c.req.query('month');
  if (rawMonth !== undefined && !isoMonthSchema.safeParse(rawMonth).success) {
    return c.json({ error: 'Invalid month format, expected YYYY-MM' }, 400);
  }
  const month = rawMonth || getMonthKey(logicalToday);

  const monthDates = buildMonthDates(month);
  const monthStart = monthDates[0]!;
  const monthEnd = monthDates[monthDates.length - 1]!;
  const streakLookbackStart = addDays(logicalToday, -60);

  // Fetch month and streak lookback separately when far apart so >400d never truncates streaks
  const disjoint = monthEnd < streakLookbackStart || monthStart > logicalToday;
  const [summaryMap, momentumMap] = disjoint
    ? await Promise.all([
        computeRangeDaySummaries(userId, monthStart, monthEnd, waterTargetMl, settings.dayResetHour),
        computeRangeDaySummaries(
          userId,
          streakLookbackStart,
          logicalToday,
          waterTargetMl,
          settings.dayResetHour,
        ),
      ])
    : await (async () => {
        const queryFrom = monthStart < streakLookbackStart ? monthStart : streakLookbackStart;
        const queryTo = monthEnd > logicalToday ? monthEnd : logicalToday;
        const combined = await computeRangeDaySummaries(
          userId,
          queryFrom,
          queryTo,
          waterTargetMl,
          settings.dayResetHour,
        );
        return [combined, combined] as const;
      })();

  const days = monthDates.map((date) => {
    const isFuture = date > logicalToday;
    const base = summaryMap.get(date);
    if (isFuture || !base) {
      return {
        date,
        score: 0,
        tier: 'empty' as DayTier,
        top3Done: 0,
        top3Total: 0,
        habitsDone: 0,
        habitsTotal: 0,
        waterMl: null,
        waterTargetMl,
        waterHit: false,
        sleepMins: null,
        sleepQuality: null,
        focusMins: 0,
        phoneMins: null,
        workoutCount: 0,
        prCount: 0,
        shutdownDone: false,
        isFuture,
        isToday: date === logicalToday,
        isGraceEditable: false,
      };
    }
    return {
      ...base,
      isFuture: false,
      isToday: date === logicalToday,
      isGraceEditable: date === yesterday,
    };
  });

  // Momentum & streak always anchored to logicalToday
  const momentumDays = buildDateList(streakLookbackStart, logicalToday).map((d) => ({
    date: d,
    tier: momentumMap.get(d)?.tier ?? ('empty' as DayTier),
  }));
  const momentum = computeMomentumStats(momentumDays, logicalToday);

  // Month-level rollups (past + today only)
  const elapsedDays = days.filter((d) => !d.isFuture);
  const activeElapsed = elapsedDays.filter((d) => d.tier !== 'empty');
  const fullSweepCount = elapsedDays.filter((d) => d.tier === 'full_sweep').length;
  const monthAvgScore =
    activeElapsed.length > 0
      ? Math.round(activeElapsed.reduce((acc, d) => acc + d.score, 0) / activeElapsed.length)
      : 0;
  const totalFocusMins = elapsedDays.reduce((acc, d) => acc + d.focusMins, 0);
  const totalWorkouts = elapsedDays.reduce((acc, d) => acc + d.workoutCount, 0);
  const totalPrs = elapsedDays.reduce((acc, d) => acc + d.prCount, 0);

  return c.json({
    month,
    today: logicalToday,
    yesterday,
    days,
    summary: {
      activeStreak: momentum.activeStreak,
      momentum14dPct: momentum.momentum14dPct,
      missedYesterday: momentum.missedYesterday,
      fullSweepCount,
      showedUpCount: activeElapsed.length,
      monthAvgScore,
      totalFocusMins,
      totalWorkouts,
      totalPrs,
    },
  });
});

calendarRoutes.get('/day/:date', async (c) => {
  const userId = c.get('userId');
  const dateParam = c.req.param('date');
  if (!isoDateSchema.safeParse(dateParam).success) {
    return c.json({ error: 'Invalid date format, expected YYYY-MM-DD' }, 400);
  }

  const settings = await getOrCreateSettings(userId);
  const logicalToday = getLogicalDate(new Date(), settings.dayResetHour);
  if (dateParam > logicalToday) {
    return c.json({ error: 'Cannot inspect future dates' }, 400);
  }

  const yesterday = addDays(logicalToday, -1);
  const { start: focusStart, end: focusEnd } = getLogicalDayUtcBounds(
    dateParam,
    settings.dayResetHour,
  );
  const weekday = getIsoWeekday(dateParam);
  const waterTargetMl = settings.waterTargetMl ?? 2500;
  const db = getDb();

  const [
    dailyLogRows,
    activeHabits,
    dayHabitLogs,
    dayTasks,
    activeProjects,
    dayFocusRows,
    dayWorkouts,
    allTemplates,
    allExercises,
    latestBwRows,
  ] = await Promise.all([
    db
      .select()
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), eq(dailyLogs.date, dateParam))),
    db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, userId), eq(habits.active, true)))
      .orderBy(asc(habits.position), asc(habits.createdAt)),
    db
      .select()
      .from(habitLogs)
      .where(and(eq(habitLogs.userId, userId), eq(habitLogs.date, dateParam))),
    db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.scheduledDate, dateParam),
          ne(tasks.status, 'dropped'),
        ),
      )
      .orderBy(asc(tasks.position), asc(tasks.createdAt)),
    db
      .select({ id: projects.id, title: projects.title })
      .from(projects)
      .where(eq(projects.userId, userId)),
    db
      .select({
        id: focusSessions.id,
        durationMins: focusSessions.durationMins,
        mode: focusSessions.mode,
        note: focusSessions.note,
        startedAt: focusSessions.startedAt,
      })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, focusStart),
          lt(focusSessions.startedAt, focusEnd),
        ),
      )
      .orderBy(asc(focusSessions.startedAt)),
    db
      .select()
      .from(workouts)
      .where(
        and(
          eq(workouts.userId, userId),
          eq(workouts.date, dateParam),
          eq(workouts.status, 'completed'),
        ),
      )
      .orderBy(asc(workouts.startedAt)),
    db
      .select({ id: workoutTemplates.id, name: workoutTemplates.name })
      .from(workoutTemplates)
      .where(eq(workoutTemplates.userId, userId)),
    db
      .select({ id: exercises.id, name: exercises.name, type: exercises.type })
      .from(exercises)
      .where(eq(exercises.userId, userId)),
    db
      .select({ bodyweightKg: dailyLogs.bodyweightKg })
      .from(dailyLogs)
      .where(
        and(
          eq(dailyLogs.userId, userId),
          lte(dailyLogs.date, dateParam),
          isNotNull(dailyLogs.bodyweightKg),
        ),
      )
      .orderBy(desc(dailyLogs.date))
      .limit(1),
  ]);

  const workoutIds = dayWorkouts.map((w) => w.id);
  const dayWorkoutSets =
    workoutIds.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.userId, userId),
              inArray(workoutSets.workoutId, workoutIds),
              eq(workoutSets.completed, true),
            ),
          )
      : [];

  const templateMap = new Map(allTemplates.map((t) => [t.id, t.name]));
  const exerciseMap = new Map(allExercises.map((e) => [e.id, e]));

  const workoutsDossier = dayWorkouts.map((w) => {
    const sets = dayWorkoutSets.filter((s) => s.workoutId === w.id);
    const bw = w.bodyweightKg != null ? Number(w.bodyweightKg) : 0;
    const totalVolumeKg = Math.round(
      sets.reduce((acc, s) => {
        if (s.tag === 'warmup') return acc;
        const ex = exerciseMap.get(s.exerciseId);
        const eff = computeEffectiveLoadKg(
          ex?.type ?? 'weighted',
          s.weightKg != null ? Number(s.weightKg) : 0,
          bw,
        );
        return acc + eff * (s.reps ?? 0);
      }, 0),
    );
    const prs = sets
      .filter((s) => s.isPr)
      .map((s) => ({
        setId: s.id,
        exerciseName: exerciseMap.get(s.exerciseId)?.name ?? 'Exercise',
        weightKg: s.weightKg != null ? Number(s.weightKg) : null,
        reps: s.reps ?? null,
        durationSec: s.durationSec ?? null,
        prTypes: s.prTypes ?? [],
      }));

    return {
      id: w.id,
      templateName: (w.templateId ? templateMap.get(w.templateId) : null) ?? 'Workout Session',
      durationMins: w.durationMins,
      totalSets: sets.filter((s) => s.tag !== 'warmup').length,
      totalVolumeKg,
      prCount: prs.length,
      prs,
      notes: w.notes,
    };
  });

  const dailyLog = dailyLogRows[0] ?? {
    userId,
    date: dateParam,
    sleepStart: null,
    sleepEnd: null,
    sleepQuality: null,
    phoneMinsManual: null,
    energyScore: null,
    waterMl: null,
    bodyweightKg: null,
    scratchpadMd: '',
    reflectionWin: '',
    reflectionBlocker: '',
    reflectionNext: '',
    shutdownDone: false,
  };

  const habitLogMap = new Map(dayHabitLogs.map((l) => [l.habitId, l]));
  const mergedHabits = activeHabits.map((h) => {
    const log = habitLogMap.get(h.id);
    return {
      ...h,
      targetValue: Number(h.targetValue ?? 1),
      isScheduledToday: h.scheduleDays.includes(weekday),
      log: log
        ? {
            id: log.id,
            value: Number(log.value),
            completed: log.completed,
            targetSnapshot: log.targetSnapshot ? Number(log.targetSnapshot) : null,
          }
        : null,
    };
  });

  const projectMap = new Map(activeProjects.map((p) => [p.id, p.title]));
  const enrichTask = (t: (typeof dayTasks)[number]) => ({
    ...t,
    projectTitle: t.projectId ? (projectMap.get(t.projectId) ?? null) : null,
  });

  const top3 = dayTasks.filter((t) => t.isTop3).slice(0, 3).map(enrichTask);
  const top3Ids = new Set(top3.map((t) => t.id));
  const otherTasks = dayTasks.filter((t) => !top3Ids.has(t.id)).map(enrichTask);

  const focusMins = dayFocusRows.reduce((acc, s) => acc + s.durationMins, 0);
  const sleepMins = calculateSleepMinutes(
    dailyLog.sleepStart instanceof Date ? dailyLog.sleepStart.toISOString() : dailyLog.sleepStart,
    dailyLog.sleepEnd instanceof Date ? dailyLog.sleepEnd.toISOString() : dailyLog.sleepEnd,
  );

  const scheduledHabits = mergedHabits.filter((h) => h.isScheduledToday);
  const habitsDone = scheduledHabits.filter((h) => h.log?.completed).length;
  const top3Done = top3.filter((t) => t.status === 'done').length;

  const scoreInput = {
    top3Done,
    top3Total: top3.length,
    habitsDone,
    habitsTotal: scheduledHabits.length,
    sleepLogged: sleepMins != null && sleepMins > 0,
    waterMl: dailyLog.waterMl ?? 0,
    waterTargetMl,
    shutdownDone: dailyLog.shutdownDone,
    focusMins,
    workoutCompleted: workoutsDossier.length > 0,
  };
  const score = computeDailyScore(scoreInput);
  const tier = computeDayTier(scoreInput, score);

  return c.json({
    date: dateParam,
    logicalToday,
    isToday: dateParam === logicalToday,
    canGraceEdit: dateParam === yesterday,
    score,
    tier,
    settings: {
      weightUnit: settings.weightUnit,
      waterTargetMl,
      dayResetHour: settings.dayResetHour,
    },
    dailyLog: {
      date: dailyLog.date,
      sleepStart:
        dailyLog.sleepStart instanceof Date ? dailyLog.sleepStart.toISOString() : dailyLog.sleepStart,
      sleepEnd:
        dailyLog.sleepEnd instanceof Date ? dailyLog.sleepEnd.toISOString() : dailyLog.sleepEnd,
      sleepQuality: dailyLog.sleepQuality,
      phoneMinsManual: dailyLog.phoneMinsManual,
      energyScore: dailyLog.energyScore,
      waterMl: dailyLog.waterMl,
      bodyweightKg: dailyLog.bodyweightKg != null ? Number(dailyLog.bodyweightKg) : null,
      scratchpadMd: dailyLog.scratchpadMd,
      reflectionWin: dailyLog.reflectionWin,
      reflectionBlocker: dailyLog.reflectionBlocker,
      reflectionNext: dailyLog.reflectionNext,
      shutdownDone: dailyLog.shutdownDone,
    },
    latestBodyweightKg:
      latestBwRows[0]?.bodyweightKg != null ? Number(latestBwRows[0].bodyweightKg) : null,
    sleepMins,
    focusMins,
    focusSessions: dayFocusRows.map((s) => ({
      id: s.id,
      durationMins: s.durationMins,
      mode: s.mode,
      note: s.note,
      startedAt: s.startedAt.toISOString(),
    })),
    habits: mergedHabits,
    top3,
    tasks: otherTasks,
    workouts: workoutsDossier,
  });
});
