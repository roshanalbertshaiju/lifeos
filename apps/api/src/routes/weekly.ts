import { Hono } from 'hono';
import { and, asc, desc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import {
  addDays,
  dailyLogs,
  focusSessions,
  getIsoWeekday,
  getLogicalDate,
  getLogicalDayUtcBounds,
  getWeeklyResetTarget,
  habitLogs,
  habits,
  isoDateSchema,
  targets,
  tasks,
  weeklyResetCommitSchema,
  weeklyResets,
  workouts,
  workoutSets,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { parseJsonBody } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';
import { generateWeeklyResetSummary } from '../services/geminiCoach.js';
import { invalidateCoachContextCache } from '../services/coachContext.js';

export const weeklyRoutes = new Hono<{ Variables: AuthVariables }>();

function buildDateRange(fromDate: string, days: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    out.push(addDays(fromDate, i));
  }
  return out;
}

weeklyRoutes.get('/weekly-reset', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const settings = await getOrCreateSettings(userId);
  const rawDate = c.req.query('date');
  const rawHour = c.req.query('hour');
  const parsedHour = rawHour != null ? Number.parseInt(rawHour, 10) : Number.NaN;
  const nowDate = new Date();
  if (!Number.isNaN(parsedHour) && parsedHour >= 0 && parsedHour <= 23) {
    nowDate.setHours(parsedHour);
  }
  if (rawDate !== undefined && !isoDateSchema.safeParse(rawDate).success) {
    return c.json({ error: 'Invalid date' }, 400);
  }
  const today = rawDate || getLogicalDate(nowDate, settings.dayResetHour);

  const windowInfo = getWeeklyResetTarget(today, nowDate);
  const reviewEnd = windowInfo.reviewEndDate;
  const reviewStart = addDays(reviewEnd, -6);
  const dates = buildDateRange(reviewStart, 7);
  const { start: focusWindowStart } = getLogicalDayUtcBounds(reviewStart, settings.dayResetHour);
  const { end: focusWindowEnd } = getLogicalDayUtcBounds(reviewEnd, settings.dayResetHour);

  const [
    existingResetRows,
    logRows,
    focusRows,
    habitRows,
    habitLogRows,
    workoutRows,
    taskRows,
    nextTargetsRows,
  ] = await Promise.all([
    db
      .select()
      .from(weeklyResets)
      .where(
        and(eq(weeklyResets.userId, userId), eq(weeklyResets.weekKey, windowInfo.reviewWeekKey)),
      ),
    db
      .select({
        date: dailyLogs.date,
        reflectionWin: dailyLogs.reflectionWin,
        reflectionBlocker: dailyLogs.reflectionBlocker,
        reflectionNext: dailyLogs.reflectionNext,
      })
      .from(dailyLogs)
      .where(
        and(
          eq(dailyLogs.userId, userId),
          gte(dailyLogs.date, reviewStart),
          lte(dailyLogs.date, reviewEnd),
        ),
      )
      .orderBy(desc(dailyLogs.date)),
    db
      .select({
        startedAt: focusSessions.startedAt,
        durationMins: focusSessions.durationMins,
      })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, focusWindowStart),
          lt(focusSessions.startedAt, focusWindowEnd),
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
      .where(
        and(
          eq(habitLogs.userId, userId),
          gte(habitLogs.date, reviewStart),
          lte(habitLogs.date, reviewEnd),
        ),
      ),
    db
      .select({ id: workouts.id, date: workouts.date })
      .from(workouts)
      .where(
        and(
          eq(workouts.userId, userId),
          eq(workouts.status, 'completed'),
          gte(workouts.date, reviewStart),
          lte(workouts.date, reviewEnd),
        ),
      ),
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        listName: tasks.listName,
        status: tasks.status,
        rolloverCount: tasks.rolloverCount,
        scheduledDate: tasks.scheduledDate,
        completedAt: tasks.completedAt,
      })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), ne(tasks.status, 'dropped')))
      .orderBy(desc(tasks.rolloverCount), asc(tasks.position)),
    db
      .select()
      .from(targets)
      .where(
        and(
          eq(targets.userId, userId),
          eq(targets.periodType, 'weekly'),
          eq(targets.periodKey, windowInfo.nextWeekKey),
        ),
      )
      .orderBy(asc(targets.position), asc(targets.createdAt)),
  ]);

  const habitLogMap = new Map(habitLogRows.map((l) => [`${l.habitId}:${l.date}`, l.completed]));
  let totalScheduled = 0;
  let totalDone = 0;
  const habitDropoffs: Array<{ id: string; name: string; pct: number; done: number; total: number }> = [];

  for (const h of habitRows) {
    const sched = dates.filter((d) => h.scheduleDays.includes(getIsoWeekday(d)));
    if (sched.length === 0) continue;
    const done = sched.filter((d) => Boolean(habitLogMap.get(`${h.id}:${d}`))).length;
    totalScheduled += sched.length;
    totalDone += done;
    const pct = Math.round((done / sched.length) * 100);
    if (pct < 70) {
      habitDropoffs.push({ id: h.id, name: h.name, pct, done, total: sched.length });
    }
  }
  habitDropoffs.sort((a, b) => a.pct - b.pct);

  const habitCompletionPct = totalScheduled > 0 ? Math.round((totalDone / totalScheduled) * 100) : 0;
  const deepWorkMins = focusRows.reduce((acc, f) => acc + f.durationMins, 0);
  const deepWorkHours = Math.round((deepWorkMins / 60) * 10) / 10;

  const workoutIdList = workoutRows.map((w) => w.id);
  const setRows =
    workoutIdList.length > 0
      ? await db
          .select({ workoutId: workoutSets.workoutId })
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.userId, userId),
              inArray(workoutSets.workoutId, workoutIdList),
              eq(workoutSets.completed, true),
              eq(workoutSets.isPr, true),
            ),
          )
      : [];
  const prsHit = setRows.length;

  const tasksCompleted = taskRows.filter(
    (t) =>
      t.status === 'done' &&
      t.completedAt &&
      getLogicalDate(t.completedAt, settings.dayResetHour) >= reviewStart &&
      getLogicalDate(t.completedAt, settings.dayResetHour) <= reviewEnd,
  ).length;

  const stuckTasks = taskRows
    .filter((t) => t.status === 'todo' && t.rolloverCount >= 3)
    .slice(0, 8)
    .map((t) => ({
      id: t.id,
      title: t.title,
      listName: t.listName,
      rolloverCount: t.rolloverCount,
      scheduledDate: t.scheduledDate,
    }));

  const reflections = logRows
    .filter((l) => l.reflectionWin || l.reflectionBlocker || l.reflectionNext)
    .map((l) => ({
      date: l.date,
      win: l.reflectionWin,
      blocker: l.reflectionBlocker,
      next: l.reflectionNext,
    }));

  const existing = existingResetRows[0] ?? null;
  let aiSummary = existing?.aiSummary?.trim() ?? '';
  if (!aiSummary) {
    aiSummary = await generateWeeklyResetSummary({
      weekKey: windowInfo.reviewWeekKey,
      habitCompletionPct,
      deepWorkHours,
      tasksCompleted,
      stuckCount: stuckTasks.length,
      workoutsCompleted: workoutRows.length,
      prsHit,
      dropoffHabits: habitDropoffs.map((h) => `${h.name} (${h.pct}%)`),
      wins: reflections.map((r) => r.win).filter(Boolean),
      blockers: reflections.map((r) => r.blocker).filter(Boolean),
    });

    // Cache generated synthesis without sealing the week yet
    const now = new Date();
    await db
      .insert(weeklyResets)
      .values({
        userId,
        weekKey: windowInfo.reviewWeekKey,
        aiSummary,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [weeklyResets.userId, weeklyResets.weekKey],
        set: { aiSummary, updatedAt: now },
      });
  }

  return c.json({
    weekKey: windowInfo.reviewWeekKey,
    nextWeekKey: windowInfo.nextWeekKey,
    fromDate: reviewStart,
    toDate: reviewEnd,
    windowActive: windowInfo.active,
    sealed: Boolean(existing?.sealedAt),
    sealedAt: existing?.sealedAt?.toISOString() ?? null,
    aiSummary,
    topWin: existing?.topWin ?? '',
    topBlocker: existing?.topBlocker ?? '',
    stats: {
      habitCompletionPct,
      deepWorkHours,
      tasksCompleted,
      stuckCount: stuckTasks.length,
      workoutsCompleted: workoutRows.length,
      prsHit,
    },
    habitDropoffs: habitDropoffs.slice(0, 4),
    stuckTasks,
    reflections,
    nextWeekTargets: nextTargetsRows,
  });
});

weeklyRoutes.post('/weekly-reset/commit', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, weeklyResetCommitSchema, {
    invalidMessage: 'Invalid weekly reset payload',
  });
  if (!parsed.ok) return parsed.response;

  const { weekKey, nextWeekKey, topWin, topBlocker, aiSummary, pruneTasks, nextWeekTargets } =
    parsed.data;
  const db = getDb();
  const now = new Date();

  const pruneByTask = new Map<string, 'keep' | 'backlog' | 'drop'>();
  for (const p of pruneTasks) {
    pruneByTask.set(p.taskId, p.action);
  }
  const backlogIds: string[] = [];
  const dropIds: string[] = [];
  for (const [taskId, action] of pruneByTask) {
    if (action === 'backlog') backlogIds.push(taskId);
    else if (action === 'drop') dropIds.push(taskId);
  }

  const createdTargets = await db.transaction(async (tx) => {
    await tx
      .insert(weeklyResets)
      .values({
        userId,
        weekKey,
        aiSummary: aiSummary ?? '',
        topWin,
        topBlocker,
        sealedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [weeklyResets.userId, weeklyResets.weekKey],
        set: {
          ...(aiSummary !== undefined ? { aiSummary } : {}),
          topWin,
          topBlocker,
          sealedAt: now,
          updatedAt: now,
        },
      });

    if (backlogIds.length > 0) {
      await tx
        .update(tasks)
        .set({ scheduledDate: null, isTop3: false, updatedAt: now })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, backlogIds)));
    }
    if (dropIds.length > 0) {
      await tx
        .update(tasks)
        .set({ status: 'dropped', isTop3: false, updatedAt: now })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, dropIds)));
    }

    const created = [];
    if (nextWeekTargets.length > 0) {
      const [existingTargets, maxRows] = await Promise.all([
        tx
          .select({ title: targets.title })
          .from(targets)
          .where(
            and(
              eq(targets.userId, userId),
              eq(targets.periodType, 'weekly'),
              eq(targets.periodKey, nextWeekKey),
            ),
          ),
        tx
          .select({ maxPos: sql<number>`COALESCE(MAX(${targets.position}), 0)` })
          .from(targets)
          .where(eq(targets.userId, userId)),
      ]);
      const seenTitles = new Set(existingTargets.map((t) => t.title.trim().toLowerCase()));
      let nextPos = Number(maxRows[0]?.maxPos ?? 0) + 1000;

      for (const rawTitle of nextWeekTargets) {
        const title = rawTitle.trim();
        if (!title) continue;
        const normalized = title.toLowerCase();
        if (seenTitles.has(normalized)) continue;
        seenTitles.add(normalized);
        const [row] = await tx
          .insert(targets)
          .values({
            userId,
            title,
            periodType: 'weekly',
            periodKey: nextWeekKey,
            completed: false,
            position: nextPos,
          })
          .returning();
        if (row) created.push(row);
        nextPos += 1000;
      }
    }
    return created;
  });

  invalidateCoachContextCache(userId);

  return c.json({
    ok: true,
    weekKey,
    nextWeekKey,
    sealedAt: now.toISOString(),
    createdTargets,
  });
});
