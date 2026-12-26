import { Hono } from 'hono';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { dailyLogs, shutdownCommitSchema, tasks } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const shutdownRoutes = new Hono<{ Variables: AuthVariables }>();

shutdownRoutes.post('/shutdown', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = shutdownCommitSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid shutdown payload', issues: parsed.error.issues }, 400);
  }

  const {
    date,
    tomorrowDate,
    triage,
    dailyLogPatch,
    tomorrowTop3Ids,
    tomorrowNewTop3Titles,
    sleepStart,
    sleepTargetDate,
  } = parsed.data;

  const db = getDb();
  const now = new Date();

  // 1. Batch triage decisions by action + upsert daily_logs in parallel
  const tomorrowIds = triage.filter((i) => i.action === 'tomorrow').map((i) => i.taskId);
  const backlogIds = triage.filter((i) => i.action === 'backlog').map((i) => i.taskId);
  const dropIds = triage.filter((i) => i.action === 'drop').map((i) => i.taskId);

  const logUpdates: Record<string, unknown> = {
    shutdownDone: true,
    updatedAt: now,
  };
  if (dailyLogPatch?.phoneMinsManual !== undefined) {
    logUpdates.phoneMinsManual = dailyLogPatch.phoneMinsManual;
  }
  if (dailyLogPatch?.energyScore !== undefined) {
    logUpdates.energyScore = dailyLogPatch.energyScore;
  }
  if (dailyLogPatch?.waterMl !== undefined) {
    logUpdates.waterMl = dailyLogPatch.waterMl;
  }
  if (dailyLogPatch?.reflectionWin !== undefined) {
    logUpdates.reflectionWin = dailyLogPatch.reflectionWin;
  }
  if (dailyLogPatch?.reflectionBlocker !== undefined) {
    logUpdates.reflectionBlocker = dailyLogPatch.reflectionBlocker;
  }
  if (dailyLogPatch?.reflectionNext !== undefined) {
    logUpdates.reflectionNext = dailyLogPatch.reflectionNext;
  }

  const resolvedSleepTargetDate = sleepTargetDate ?? tomorrowDate;
  const sleepOnSameDate = Boolean(sleepStart && resolvedSleepTargetDate === date);
  if (sleepOnSameDate && sleepStart) {
    logUpdates.sleepStart = new Date(sleepStart);
    logUpdates.sleepEnd = null;
    logUpdates.sleepQuality = null;
  }

  const stage1Ops: Array<Promise<unknown>> = [
    db
      .insert(dailyLogs)
      .values({
        userId,
        date,
        sleepStart: sleepOnSameDate && sleepStart ? new Date(sleepStart) : null,
        sleepEnd: null,
        sleepQuality: null,
        phoneMinsManual: dailyLogPatch?.phoneMinsManual ?? null,
        energyScore: dailyLogPatch?.energyScore ?? null,
        waterMl: dailyLogPatch?.waterMl ?? null,
        reflectionWin: dailyLogPatch?.reflectionWin ?? '',
        reflectionBlocker: dailyLogPatch?.reflectionBlocker ?? '',
        reflectionNext: dailyLogPatch?.reflectionNext ?? '',
        shutdownDone: true,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [dailyLogs.userId, dailyLogs.date],
        set: logUpdates,
      }),
  ];

  if (sleepStart && !sleepOnSameDate) {
    stage1Ops.push(
      db
        .insert(dailyLogs)
        .values({
          userId,
          date: resolvedSleepTargetDate,
          sleepStart: new Date(sleepStart),
          sleepEnd: null,
          sleepQuality: null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [dailyLogs.userId, dailyLogs.date],
          set: {
            sleepStart: new Date(sleepStart),
            sleepEnd: null,
            sleepQuality: null,
            updatedAt: now,
          },
        }),
    );
  }

  if (tomorrowIds.length > 0) {
    stage1Ops.push(
      db
        .update(tasks)
        .set({
          scheduledDate: tomorrowDate,
          isTop3: false,
          rolloverCount: sql`${tasks.rolloverCount} + 1`,
          updatedAt: now,
        })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, tomorrowIds))),
    );
  }
  if (backlogIds.length > 0) {
    stage1Ops.push(
      db
        .update(tasks)
        .set({
          scheduledDate: null,
          isTop3: false,
          updatedAt: now,
        })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, backlogIds))),
    );
  }
  if (dropIds.length > 0) {
    stage1Ops.push(
      db
        .update(tasks)
        .set({
          status: 'dropped',
          isTop3: false,
          updatedAt: now,
        })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, dropIds))),
    );
  }

  await Promise.all(stage1Ops);

  // 3. Set Tomorrow's Top 3 (up to 3 total across selected existing IDs + newly typed titles)
  const totalRequested = tomorrowTop3Ids.length + tomorrowNewTop3Titles.length;
  if (totalRequested > 0) {
    // Unpin existing tomorrow Top 3 first so selection is authoritative
    await db
      .update(tasks)
      .set({ isTop3: false, updatedAt: now })
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.scheduledDate, tomorrowDate),
          eq(tasks.isTop3, true),
        ),
      );

    const cappedIds = tomorrowTop3Ids.slice(0, 3);
    const remainingSlots = Math.max(0, 3 - cappedIds.length);
    const titlesToCreate = tomorrowNewTop3Titles.slice(0, remainingSlots);

    const stage2Ops: Array<Promise<unknown>> = [];
    if (cappedIds.length > 0) {
      stage2Ops.push(
        db
          .update(tasks)
          .set({
            scheduledDate: tomorrowDate,
            isTop3: true,
            status: 'todo',
            updatedAt: now,
          })
          .where(and(eq(tasks.userId, userId), inArray(tasks.id, cappedIds))),
      );
    }
    if (titlesToCreate.length > 0) {
      stage2Ops.push(
        db.insert(tasks).values(
          titlesToCreate.map((title, i) => ({
            userId,
            title,
            listName: 'Inbox',
            scheduledDate: tomorrowDate,
            isTop3: true,
            position: 500 + i * 100,
          })),
        ),
      );
    }
    await Promise.all(stage2Ops);
  }

  return c.json({
    ok: true,
    date,
    tomorrowDate,
    shutdownDone: true,
  });
});
