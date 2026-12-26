import { Hono } from 'hono';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  createHabitSchema,
  habitLogs,
  habits,
  updateHabitSchema,
  upsertHabitLogSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { isPgErrorCode, parseJsonBody, parseUuidParam } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';

export const habitRoutes = new Hono<{ Variables: AuthVariables }>();

habitRoutes.get('/habits', async (c) => {
  const userId = c.get('userId');
  const includeArchived = c.req.query('includeArchived') === 'true';
  const db = getDb();

  const rows = await db
    .select()
    .from(habits)
    .where(
      includeArchived
        ? eq(habits.userId, userId)
        : and(eq(habits.userId, userId), eq(habits.active, true)),
    )
    .orderBy(asc(habits.position), asc(habits.createdAt));

  return c.json({
    habits: rows.map((h) => ({ ...h, targetValue: Number(h.targetValue ?? 1) })),
  });
});

habitRoutes.post('/habits', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, createHabitSchema, {
    invalidMessage: 'Invalid habit payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  let position = d.position;
  if (position === undefined) {
    const [row] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${habits.position}), 0)` })
      .from(habits)
      .where(eq(habits.userId, userId));
    position = Number(row?.maxPos ?? 0) + 1000;
  }

  try {
    const [created] = await db
      .insert(habits)
      .values({
        id: d.id,
        userId,
        name: d.name,
        groupName: d.groupName,
        type: d.type,
        targetValue: d.targetValue.toFixed(2),
        unit: d.unit,
        scheduleDays: d.scheduleDays,
        targetPerWeek: d.targetPerWeek ?? null,
        autoSource: d.autoSource,
        position,
      })
      .returning();

    return c.json({ habit: { ...created!, targetValue: Number(created!.targetValue ?? 1) } }, 201);
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

habitRoutes.patch('/habits/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateHabitSchema, {
    invalidMessage: 'Invalid habit update payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (d.name !== undefined) patch.name = d.name;
  if (d.groupName !== undefined) patch.groupName = d.groupName;
  if (d.type !== undefined) patch.type = d.type;
  if (d.targetValue !== undefined) patch.targetValue = d.targetValue.toFixed(2);
  if (d.unit !== undefined) patch.unit = d.unit;
  if (d.scheduleDays !== undefined) patch.scheduleDays = d.scheduleDays;
  if (d.targetPerWeek !== undefined) patch.targetPerWeek = d.targetPerWeek;
  if (d.autoSource !== undefined) patch.autoSource = d.autoSource;
  if (d.active !== undefined) patch.active = d.active;
  if (d.position !== undefined) patch.position = d.position;

  const [updated] = await db
    .update(habits)
    .set(patch)
    .where(and(eq(habits.id, id), eq(habits.userId, userId)))
    .returning();

  if (!updated) return c.json({ error: 'Habit not found' }, 404);
  return c.json({ habit: { ...updated, targetValue: Number(updated.targetValue ?? 1) } });
});

habitRoutes.delete('/habits/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const db = getDb();

  // Soft-archive to preserve historical heatmaps
  const [archived] = await db
    .update(habits)
    .set({ active: false, updatedAt: new Date() })
    .where(and(eq(habits.id, id), eq(habits.userId, userId)))
    .returning();

  if (!archived) return c.json({ error: 'Habit not found' }, 404);
  return c.json({ ok: true, id: archived.id });
});

habitRoutes.put('/habits/:id/log', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const habitId = idRes.id;
  const parsed = await parseJsonBody(c, upsertHabitLogSchema, {
    invalidMessage: 'Invalid habit log payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const [habit] = await db
    .select({ id: habits.id, targetValue: habits.targetValue })
    .from(habits)
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)));
  if (!habit) return c.json({ error: 'Habit not found' }, 404);

  const targetNum = Number(habit.targetValue ?? 1);
  const { date, value, completed } = parsed.data;

  const nextValue =
    value !== undefined ? value : completed ? targetNum : 0;
  const nextCompleted =
    completed !== undefined ? completed : nextValue >= targetNum;

  const now = new Date();
  const [saved] = await db
    .insert(habitLogs)
    .values({
      userId,
      habitId,
      date,
      value: nextValue.toFixed(2),
      targetSnapshot: targetNum.toFixed(2),
      completed: nextCompleted,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [habitLogs.habitId, habitLogs.date],
      set: {
        value: nextValue.toFixed(2),
        targetSnapshot: targetNum.toFixed(2),
        completed: nextCompleted,
        updatedAt: now,
      },
    })
    .returning();

  return c.json({
    log: {
      ...saved!,
      value: Number(saved!.value),
      targetSnapshot: saved!.targetSnapshot ? Number(saved!.targetSnapshot) : null,
    },
  });
});
