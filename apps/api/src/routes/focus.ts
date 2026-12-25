import { Hono } from 'hono';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import {
  addDays,
  createFocusSessionSchema,
  focusSessions,
  getLogicalDate,
  habitLogs,
  habits,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const focusRoutes = new Hono<{ Variables: AuthVariables }>();

focusRoutes.get('/focus-sessions', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const sessions = await db
    .select()
    .from(focusSessions)
    .where(eq(focusSessions.userId, userId))
    .orderBy(desc(focusSessions.startedAt))
    .limit(50);

  return c.json({ sessions });
});

focusRoutes.post('/focus-sessions', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = createFocusSessionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid focus session payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const d = parsed.data;
  const startedAt = d.startedAt ? new Date(d.startedAt) : new Date();

  const [created] = await db
    .insert(focusSessions)
    .values({
      id: d.id,
      userId,
      taskId: d.taskId ?? null,
      projectId: d.projectId ?? null,
      startedAt,
      durationMins: d.durationMins,
      mode: d.mode,
      note: d.note,
    })
    .returning();

  // Auto-sync any active habit with autoSource === 'focus_mins'
  const settings = await getOrCreateSettings(userId);
  const logicalDate = getLogicalDate(startedAt, settings.dayResetHour);
  const tomorrowDate = addDays(logicalDate, 1);

  const focusHabits = await db
    .select()
    .from(habits)
    .where(
      and(
        eq(habits.userId, userId),
        eq(habits.active, true),
        eq(habits.autoSource, 'focus_mins'),
      ),
    );

  if (focusHabits.length > 0) {
    const dayRows = await db
      .select({ durationMins: focusSessions.durationMins })
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, new Date(`${logicalDate}T00:00:00.000Z`)),
          lte(focusSessions.startedAt, new Date(`${tomorrowDate}T04:00:00.000Z`)),
        ),
      );
    const totalMins = dayRows.reduce((acc, r) => acc + r.durationMins, 0);

    for (const h of focusHabits) {
      const target = Number(h.targetValue ?? 60);
      const [existingLog] = await db
        .select()
        .from(habitLogs)
        .where(and(eq(habitLogs.habitId, h.id), eq(habitLogs.date, logicalDate)));

      if (existingLog) {
        const nextVal = Math.max(Number(existingLog.value), totalMins);
        await db
          .update(habitLogs)
          .set({
            value: nextVal.toFixed(2),
            targetSnapshot: target.toFixed(2),
            completed: nextVal >= target,
            updatedAt: new Date(),
          })
          .where(eq(habitLogs.id, existingLog.id));
      } else {
        await db.insert(habitLogs).values({
          userId,
          habitId: h.id,
          date: logicalDate,
          value: totalMins.toFixed(2),
          targetSnapshot: target.toFixed(2),
          completed: totalMins >= target,
        });
      }
    }
  }

  return c.json({ session: created }, 201);
});
