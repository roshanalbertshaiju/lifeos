import { Hono } from 'hono';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import {
  createFocusSessionSchema,
  focusSessions,
  getLogicalDate,
  getLogicalDayUtcBounds,
  habitLogs,
  habits,
  projects,
  tasks,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { isPgErrorCode, parseJsonBody } from '../lib/http.js';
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
  const parsed = await parseJsonBody(c, createFocusSessionSchema, {
    invalidMessage: 'Invalid focus session payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  if (d.taskId) {
    const [t] = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, d.taskId), eq(tasks.userId, userId)));
    if (!t) return c.json({ error: 'Invalid taskId' }, 400);
  }
  if (d.projectId) {
    const [p] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, d.projectId), eq(projects.userId, userId)));
    if (!p) return c.json({ error: 'Invalid projectId' }, 400);
  }

  const startedAt = d.startedAt ? new Date(d.startedAt) : new Date();
  let created;
  try {
    [created] = await db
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
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }

  // Auto-sync any active habit with autoSource === 'focus_mins'
  const settings = await getOrCreateSettings(userId);
  const logicalDate = getLogicalDate(startedAt, settings.dayResetHour);
  const { start: dayStart, end: dayEnd } = getLogicalDayUtcBounds(
    logicalDate,
    settings.dayResetHour,
  );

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
          gte(focusSessions.startedAt, dayStart),
          lt(focusSessions.startedAt, dayEnd),
        ),
      );
    const totalMins = dayRows.reduce((acc, r) => acc + r.durationMins, 0);
    const now = new Date();

    for (const h of focusHabits) {
      const target = Number(h.targetValue ?? 60);
      await db
        .insert(habitLogs)
        .values({
          userId,
          habitId: h.id,
          date: logicalDate,
          value: totalMins.toFixed(2),
          targetSnapshot: target.toFixed(2),
          completed: totalMins >= target,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [habitLogs.habitId, habitLogs.date],
          set: {
            value: sql`GREATEST(${habitLogs.value}, ${totalMins.toFixed(2)}::numeric)`,
            targetSnapshot: target.toFixed(2),
            completed: sql`GREATEST(${habitLogs.value}, ${totalMins.toFixed(2)}::numeric) >= ${target.toFixed(2)}::numeric`,
            updatedAt: now,
          },
          setWhere: eq(habitLogs.userId, userId),
        });
    }
  }

  return c.json({ session: created }, 201);
});
