import { Hono } from 'hono';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { dailyLogs, shutdownCommitSchema, tasks } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { parseJsonBody } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';

export const shutdownRoutes = new Hono<{ Variables: AuthVariables }>();

shutdownRoutes.post('/shutdown', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, shutdownCommitSchema, {
    invalidMessage: 'Invalid shutdown payload',
  });
  if (!parsed.ok) return parsed.response;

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

  // Deduplicate triage actions by taskId (last entry wins)
  const triageByTask = new Map<string, 'tomorrow' | 'backlog' | 'drop' | 'keep'>();
  for (const item of triage) {
    triageByTask.set(item.taskId, item.action);
  }
  const tomorrowIds: string[] = [];
  const backlogIds: string[] = [];
  const dropIds: string[] = [];
  for (const [taskId, action] of triageByTask) {
    if (action === 'tomorrow') tomorrowIds.push(taskId);
    else if (action === 'backlog') backlogIds.push(taskId);
    else if (action === 'drop') dropIds.push(taskId);
  }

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

  await db.transaction(async (tx) => {
    await tx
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
      });

    if (sleepStart && !sleepOnSameDate) {
      await tx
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
        });
    }

    if (tomorrowIds.length > 0) {
      await tx
        .update(tasks)
        .set({
          scheduledDate: tomorrowDate,
          isTop3: false,
          rolloverCount: sql`${tasks.rolloverCount} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.status, 'todo'),
            inArray(tasks.id, tomorrowIds),
          ),
        );
    }
    if (backlogIds.length > 0) {
      await tx
        .update(tasks)
        .set({
          scheduledDate: null,
          isTop3: false,
          updatedAt: now,
        })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, backlogIds)));
    }
    if (dropIds.length > 0) {
      await tx
        .update(tasks)
        .set({
          status: 'dropped',
          isTop3: false,
          updatedAt: now,
        })
        .where(and(eq(tasks.userId, userId), inArray(tasks.id, dropIds)));
    }

    // Set Tomorrow's Top 3 (up to 3 total across owned, non-dropped selected IDs + newly typed titles)
    const uniqueTop3Ids = Array.from(new Set(tomorrowTop3Ids)).filter(
      (id) => !dropIds.includes(id),
    );
    const totalRequested = uniqueTop3Ids.length + tomorrowNewTop3Titles.length;
    if (totalRequested > 0) {
      await tx
        .update(tasks)
        .set({ isTop3: false, updatedAt: now })
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.scheduledDate, tomorrowDate),
            eq(tasks.isTop3, true),
          ),
        );

      const candidateIds = uniqueTop3Ids.slice(0, 3);
      let pinnedCount = 0;
      if (candidateIds.length > 0) {
        const updatedTop3 = await tx
          .update(tasks)
          .set({
            scheduledDate: tomorrowDate,
            isTop3: true,
            updatedAt: now,
          })
          .where(
            and(
              eq(tasks.userId, userId),
              inArray(tasks.id, candidateIds),
              eq(tasks.status, 'todo'),
            ),
          )
          .returning();
        pinnedCount = updatedTop3.length;
      }

      const remainingSlots = Math.max(0, 3 - pinnedCount);
      const titlesToCreate = tomorrowNewTop3Titles.slice(0, remainingSlots);
      if (titlesToCreate.length > 0) {
        await tx.insert(tasks).values(
          titlesToCreate.map((title, i) => ({
            userId,
            title,
            listName: 'Inbox',
            scheduledDate: tomorrowDate,
            isTop3: true,
            position: 500 + i * 100,
          })),
        );
      }
    }
  });

  return c.json({
    ok: true,
    date,
    tomorrowDate,
    shutdownDone: true,
  });
});
