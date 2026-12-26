import { Hono } from 'hono';
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, ne } from 'drizzle-orm';
import {
  addDays,
  calculateSleepMinutes,
  computeDailyScore,
  computeDayTier,
  computeHabitStreak,
  computeMomentumStats,
  computeRecentSleepStats,
  dailyLogs,
  detectDailySignals,
  diffDays,
  focusSessions,
  getDayPeriod,
  getIsoWeekday,
  getLogicalDate,
  getLogicalDayUtcBounds,
  getWeeklyResetTarget,
  habitLogs,
  habits,
  isoDateSchema,
  projects,
  tasks,
  upsertDailyLogSchema,
  weeklyResets,
  workouts,
  type DayTier,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { parseJsonBody } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';
import { computeRangeDaySummaries } from './calendar.js';

export const todayRoutes = new Hono<{ Variables: AuthVariables }>();

todayRoutes.get('/today', async (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const rawDate = c.req.query('date');
  if (rawDate !== undefined && !isoDateSchema.safeParse(rawDate).success) {
    return c.json({ error: 'Invalid date' }, 400);
  }
  const hasValidDate = Boolean(rawDate);
  const rawHour = c.req.query('hour');
  const parsedHour = rawHour != null ? Number.parseInt(rawHour, 10) : Number.NaN;
  const nowDate = new Date();
  if (!Number.isNaN(parsedHour) && parsedHour >= 0 && parsedHour <= 23) {
    nowDate.setHours(parsedHour);
  }

  const settings = await getOrCreateSettings(userId);
  const date = hasValidDate
    ? rawDate!
    : getLogicalDate(nowDate, settings.dayResetHour);
  const { start: focusDayStart, end: focusDayEnd } = getLogicalDayUtcBounds(
    date,
    settings.dayResetHour,
  );

  const tomorrowDate = addDays(date, 1);
  const yesterdayDate = addDays(date, -1);
  const recentLogsStart = addDays(date, -4);
  const horizonDate = addDays(date, 14);
  const streakLookbackStart = addDays(date, -60);
  const bw7dStart = addDays(date, -6);
  const weekday = getIsoWeekday(date);
  const weeklyWindow = getWeeklyResetTarget(date, nowDate);

  const [
    dailyLogRows,
    recentLogRows,
    weeklyResetRows,
    activeSleepRows,
    activeHabits,
    recentHabitLogs,
    allUserTasks,
    activeProjects,
    latestBwRows,
    recentBwRows,
    dayFocusRows,
    todayWorkoutRows,
  ] = await Promise.all([
    db
      .select()
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), eq(dailyLogs.date, date))),
    db
      .select({
        date: dailyLogs.date,
        sleepStart: dailyLogs.sleepStart,
        sleepEnd: dailyLogs.sleepEnd,
        reflectionNext: dailyLogs.reflectionNext,
        shutdownDone: dailyLogs.shutdownDone,
      })
      .from(dailyLogs)
      .where(
        and(
          eq(dailyLogs.userId, userId),
          gte(dailyLogs.date, recentLogsStart),
          lte(dailyLogs.date, date),
        ),
      ),
    db
      .select({
        weekKey: weeklyResets.weekKey,
        sealedAt: weeklyResets.sealedAt,
      })
      .from(weeklyResets)
      .where(
        and(
          eq(weeklyResets.userId, userId),
          eq(weeklyResets.weekKey, weeklyWindow.reviewWeekKey),
        ),
      ),
    db
      .select({
        date: dailyLogs.date,
        sleepStart: dailyLogs.sleepStart,
      })
      .from(dailyLogs)
      .where(
        and(
          eq(dailyLogs.userId, userId),
          gte(dailyLogs.date, yesterdayDate),
          lte(dailyLogs.date, tomorrowDate),
          isNotNull(dailyLogs.sleepStart),
          isNull(dailyLogs.sleepEnd),
        ),
      )
      .orderBy(desc(dailyLogs.date))
      .limit(1),
    db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, userId), eq(habits.active, true)))
      .orderBy(asc(habits.position), asc(habits.createdAt)),
    db
      .select()
      .from(habitLogs)
      .where(
        and(
          eq(habitLogs.userId, userId),
          gte(habitLogs.date, streakLookbackStart),
          lte(habitLogs.date, date),
        ),
      ),
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), ne(tasks.status, 'dropped')))
      .orderBy(asc(tasks.position), asc(tasks.createdAt)),
    db
      .select({
        id: projects.id,
        title: projects.title,
        deadline: projects.deadline,
      })
      .from(projects)
      .where(and(eq(projects.userId, userId), ne(projects.status, 'done'))),
    db
      .select({ bodyweightKg: dailyLogs.bodyweightKg })
      .from(dailyLogs)
      .where(
        and(
          eq(dailyLogs.userId, userId),
          lte(dailyLogs.date, date),
          isNotNull(dailyLogs.bodyweightKg),
        ),
      )
      .orderBy(desc(dailyLogs.date))
      .limit(1),
    db
      .select({ bodyweightKg: dailyLogs.bodyweightKg })
      .from(dailyLogs)
      .where(
        and(
          eq(dailyLogs.userId, userId),
          gte(dailyLogs.date, bw7dStart),
          lte(dailyLogs.date, date),
          isNotNull(dailyLogs.bodyweightKg),
        ),
      ),
    db
      .select({ durationMins: focusSessions.durationMins })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, focusDayStart),
          lt(focusSessions.startedAt, focusDayEnd),
        ),
      ),
    db
      .select({ id: workouts.id })
      .from(workouts)
      .where(
        and(
          eq(workouts.userId, userId),
          eq(workouts.date, date),
          eq(workouts.status, 'completed'),
        ),
      ),
  ]);

  const dailyLog = dailyLogRows[0] ?? {
    userId,
    date,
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
    morningBriefJson: null,
  };

  const dayHabitLogs = recentHabitLogs.filter((l) => l.date === date);
  const completedDatesByHabit = new Map<string, Set<string>>();
  for (const l of recentHabitLogs) {
    if (!l.completed) continue;
    let set = completedDatesByHabit.get(l.habitId);
    if (!set) {
      set = new Set();
      completedDatesByHabit.set(l.habitId, set);
    }
    set.add(l.date);
  }

  const habitLogMap = new Map(dayHabitLogs.map((l) => [l.habitId, l]));
  const mergedHabits = activeHabits.map((h) => {
    const log = habitLogMap.get(h.id);
    const completedSet = completedDatesByHabit.get(h.id) ?? new Set<string>();
    const streak = computeHabitStreak(h.scheduleDays, completedSet, date, 60);
    return {
      ...h,
      targetValue: Number(h.targetValue ?? 1),
      isScheduledToday: h.scheduleDays.includes(weekday),
      streak,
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

  const projectMap = new Map(activeProjects.map((p) => [p.id, p]));
  const enrichTask = (t: (typeof allUserTasks)[number]) => ({
    ...t,
    projectTitle: t.projectId ? (projectMap.get(t.projectId)?.title ?? null) : null,
  });

  // Top 3 for selected date (includes completed Top 3 for visual checkoff)
  const top3 = allUserTasks
    .filter((t) => t.isTop3 && t.scheduledDate === date)
    .slice(0, 3)
    .map(enrichTask);

  const top3Ids = new Set(top3.map((t) => t.id));

  // Scheduled for today OR overdue unfinished tasks (scheduledDate < date && status === 'todo')
  const todayTasks = allUserTasks
    .filter((t) => {
      if (top3Ids.has(t.id)) return false;
      if (t.scheduledDate === date) return true;
      if (t.scheduledDate && t.scheduledDate < date && t.status === 'todo') return true;
      return false;
    })
    .map(enrichTask);

  // Tomorrow's existing Top 3 + candidates for Shutdown Card 3
  const tomorrowTop3 = allUserTasks
    .filter((t) => t.scheduledDate === tomorrowDate && t.isTop3 && t.status === 'todo')
    .slice(0, 3)
    .map(enrichTask);

  const backlogCandidates = allUserTasks
    .filter((t) => t.status === 'todo' && !t.isTop3 && t.scheduledDate !== date)
    .slice(0, 12)
    .map(enrichTask);

  // Upcoming 14-day hard deadlines (Projects + Tasks with dueDate)
  const deadlines: Array<{
    id: string;
    kind: 'project' | 'task';
    title: string;
    dueDate: string;
    daysLeft: number;
  }> = [];

  for (const p of activeProjects) {
    if (p.deadline && p.deadline <= horizonDate && diffDays(date, p.deadline) >= -3) {
      deadlines.push({
        id: p.id,
        kind: 'project',
        title: p.title,
        dueDate: p.deadline,
        daysLeft: diffDays(date, p.deadline),
      });
    }
  }
  for (const t of allUserTasks) {
    if (
      t.status === 'todo' &&
      t.dueDate &&
      t.dueDate <= horizonDate &&
      diffDays(date, t.dueDate) >= -3
    ) {
      deadlines.push({
        id: t.id,
        kind: 'task',
        title: t.title,
        dueDate: t.dueDate,
        daysLeft: diffDays(date, t.dueDate),
      });
    }
  }
  deadlines.sort((a, b) => a.daysLeft - b.daysLeft);

  const latestBodyweight = latestBwRows[0]?.bodyweightKg ?? null;
  const bwNums = recentBwRows
    .map((r) => (r.bodyweightKg != null ? Number(r.bodyweightKg) : null))
    .filter((n): n is number => n != null && !Number.isNaN(n));
  const bodyweight7dAvg =
    bwNums.length > 0
      ? Math.round((bwNums.reduce((a, b) => a + b, 0) / bwNums.length) * 100) / 100
      : null;

  const todayFocusMins = dayFocusRows.reduce((acc, s) => acc + s.durationMins, 0);
  const screenTime = {
    date,
    totalMins: dailyLog.phoneMinsManual,
    source: 'manual' as const,
  };

  const activeSleepRow = activeSleepRows[0];
  const activeSleep =
    activeSleepRow && activeSleepRow.sleepStart
      ? {
          date: activeSleepRow.date,
          sleepStart: activeSleepRow.sleepStart.toISOString(),
        }
      : null;

  const sleepMins = calculateSleepMinutes(
    dailyLog.sleepStart instanceof Date ? dailyLog.sleepStart.toISOString() : dailyLog.sleepStart,
    dailyLog.sleepEnd instanceof Date ? dailyLog.sleepEnd.toISOString() : dailyLog.sleepEnd,
  );
  const scheduledTodayHabits = mergedHabits.filter((h) => h.isScheduledToday);
  const todayScoreInput = {
    top3Done: top3.filter((t) => t.status === 'done').length,
    top3Total: top3.length,
    habitsDone: scheduledTodayHabits.filter((h) => h.log?.completed).length,
    habitsTotal: scheduledTodayHabits.length,
    sleepLogged: sleepMins != null && sleepMins > 0,
    waterMl: dailyLog.waterMl ?? 0,
    waterTargetMl: settings.waterTargetMl ?? 2500,
    shutdownDone: dailyLog.shutdownDone,
    focusMins: todayFocusMins,
    workoutCompleted: todayWorkoutRows.length > 0,
  };
  const todayScore = computeDailyScore(todayScoreInput);
  const todayTier = computeDayTier(todayScoreInput, todayScore);

  const rangeSummaries = await computeRangeDaySummaries(
    userId,
    streakLookbackStart,
    date,
    settings.waterTargetMl ?? 2500,
    settings.dayResetHour,
  );
  const momentumDays: Array<{ date: string; tier: DayTier }> = [];
  for (let i = 60; i >= 0; i--) {
    const d = addDays(date, -i);
    momentumDays.push({
      date: d,
      tier: d === date ? todayTier : (rangeSummaries.get(d)?.tier ?? 'empty'),
    });
  }
  const momentum = computeMomentumStats(momentumDays, date);
  const yesterdayLog = recentLogRows.find((r) => r.date === yesterdayDate);
  const yesterdayNextText = yesterdayLog?.reflectionNext?.trim() ?? '';
  const sleepTrend = computeRecentSleepStats(recentLogRows, date);
  const weeklySealed = Boolean(weeklyResetRows[0]?.sealedAt);
  const weeklyResetState = {
    active: weeklyWindow.active,
    sealed: weeklySealed,
    reviewWeekKey: weeklyWindow.reviewWeekKey,
    nextWeekKey: weeklyWindow.nextWeekKey,
  };
  const top3AlreadyHasNext = Boolean(
    yesterdayNextText &&
      top3.some((t) => t.title.trim().toLowerCase() === yesterdayNextText.toLowerCase()),
  );
  const morningBrief = dailyLog.morningBriefJson ?? null;
  const signals = detectDailySignals({
    date,
    yesterdayDate,
    dayPeriod: getDayPeriod(nowDate, settings.dayResetHour),
    todayTier,
    top3Done: todayScoreInput.top3Done,
    top3Total: todayScoreInput.top3Total,
    todayFocusMins,
    phoneMins: dailyLog.phoneMinsManual,
    openTasks: [...top3, ...todayTasks].map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      rolloverCount: t.rolloverCount,
    })),
    sleepStats: sleepTrend,
    yesterdayNext: yesterdayNextText,
    top3AlreadyHasNext,
    missedYesterday: momentum.missedYesterday,
    yesterdayShutdownDone: Boolean(yesterdayLog?.shutdownDone),
    morningBrief: morningBrief
      ? {
          headline: morningBrief.headline,
          advice: morningBrief.advice,
          suggestedTop3: morningBrief.suggestedTop3,
        }
      : null,
    weeklyReset: weeklyResetState,
  });

  return c.json({
    date,
    tomorrowDate,
    yesterdayDate,
    settings,
    dailyLog: {
      ...dailyLog,
      bodyweightKg: dailyLog.bodyweightKg != null ? Number(dailyLog.bodyweightKg) : null,
    },
    activeSleep,
    screenTime,
    latestBodyweightKg: latestBodyweight != null ? Number(latestBodyweight) : null,
    bodyweight7dAvg,
    habits: mergedHabits,
    top3,
    todayTasks,
    tomorrowTop3,
    backlogCandidates,
    deadlines: deadlines.slice(0, 6),
    todayFocusMins,
    dailyScore: {
      score: todayScore,
      tier: todayTier,
    },
    momentum: {
      ...momentum,
      yesterdayShutdownDone: Boolean(yesterdayLog?.shutdownDone),
    },
    yesterdayNext: yesterdayNextText,
    sleepTrend,
    morningBrief,
    weeklyReset: weeklyResetState,
    signals,
  });
});

todayRoutes.put('/daily-logs/:date', async (c) => {
  const userId = c.get('userId');
  const dateParam = c.req.param('date');
  if (!isoDateSchema.safeParse(dateParam).success) {
    return c.json({ error: 'Invalid date format, expected YYYY-MM-DD' }, 400);
  }

  const parsed = await parseJsonBody(c, upsertDailyLogSchema, {
    invalidMessage: 'Invalid daily log payload',
  });
  if (!parsed.ok) return parsed.response;

  const data = parsed.data;
  const db = getDb();
  const now = new Date();

  const patch: Record<string, unknown> = { updatedAt: now };
  if (data.sleepStart !== undefined) patch.sleepStart = data.sleepStart ? new Date(data.sleepStart) : null;
  if (data.sleepEnd !== undefined) patch.sleepEnd = data.sleepEnd ? new Date(data.sleepEnd) : null;
  if (data.sleepQuality !== undefined) patch.sleepQuality = data.sleepQuality;
  if (data.phoneMinsManual !== undefined) patch.phoneMinsManual = data.phoneMinsManual;
  if (data.energyScore !== undefined) patch.energyScore = data.energyScore;
  if (data.waterMl !== undefined) patch.waterMl = data.waterMl;
  if (data.bodyweightKg !== undefined) {
    patch.bodyweightKg = data.bodyweightKg === null ? null : data.bodyweightKg.toFixed(2);
  }
  if (data.scratchpadMd !== undefined) patch.scratchpadMd = data.scratchpadMd;
  if (data.reflectionWin !== undefined) patch.reflectionWin = data.reflectionWin;
  if (data.reflectionBlocker !== undefined) patch.reflectionBlocker = data.reflectionBlocker;
  if (data.reflectionNext !== undefined) patch.reflectionNext = data.reflectionNext;
  if (data.shutdownDone !== undefined) patch.shutdownDone = data.shutdownDone;

  // Single atomic upsert (saves 1 DB round-trip on every vital/scratchpad edit)
  const [saved] = await db
    .insert(dailyLogs)
    .values({
      userId,
      date: dateParam,
      sleepStart: data.sleepStart ? new Date(data.sleepStart) : null,
      sleepEnd: data.sleepEnd ? new Date(data.sleepEnd) : null,
      sleepQuality: data.sleepQuality ?? null,
      phoneMinsManual: data.phoneMinsManual ?? null,
      energyScore: data.energyScore ?? null,
      waterMl: data.waterMl ?? null,
      bodyweightKg: data.bodyweightKg != null ? data.bodyweightKg.toFixed(2) : null,
      scratchpadMd: data.scratchpadMd ?? '',
      reflectionWin: data.reflectionWin ?? '',
      reflectionBlocker: data.reflectionBlocker ?? '',
      reflectionNext: data.reflectionNext ?? '',
      shutdownDone: data.shutdownDone ?? false,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [dailyLogs.userId, dailyLogs.date],
      set: patch,
    })
    .returning();

  return c.json({
    dailyLog: {
      ...saved!,
      bodyweightKg: saved!.bodyweightKg != null ? Number(saved!.bodyweightKg) : null,
    },
  });
});
