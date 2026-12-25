import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import {
  createHabitSchema,
  habitLogs,
  habits,
  updateHabitSchema,
  upsertHabitLogSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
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
  const body = await c.req.json();
  const parsed = createHabitSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid habit payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const existing = await db.select({ position: habits.position }).from(habits).where(eq(habits.userId, userId));
  const maxPos = existing.reduce((m, r) => Math.max(m, r.position), 0);

  const d = parsed.data;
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
      position: d.position ?? maxPos + 1000,
    })
    .returning();

  return c.json({ habit: { ...created!, targetValue: Number(created!.targetValue ?? 1) } }, 201);
});

habitRoutes.patch('/habits/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = await c.req.json();
  const parsed = updateHabitSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid habit update payload', issues: parsed.error.issues }, 400);
  }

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
  const id = c.req.param('id');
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
  const habitId = c.req.param('id');
  const body = await c.req.json();
  const parsed = upsertHabitLogSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid habit log payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const [habit] = await db
    .select()
    .from(habits)
    .where(and(eq(habits.id, habitId), eq(habits.userId, userId)));
  if (!habit) return c.json({ error: 'Habit not found' }, 404);

  const targetNum = Number(habit.targetValue ?? 1);
  const { date, value, completed } = parsed.data;

  const nextValue =
    value !== undefined ? value : completed ? targetNum : 0;
  const nextCompleted =
    completed !== undefined ? completed : nextValue >= targetNum;

  const [existing] = await db
    .select()
    .from(habitLogs)
    .where(and(eq(habitLogs.habitId, habitId), eq(habitLogs.date, date)));

  let saved;
  if (existing) {
    [saved] = await db
      .update(habitLogs)
      .set({
        value: nextValue.toFixed(2),
        targetSnapshot: targetNum.toFixed(2),
        completed: nextCompleted,
        updatedAt: new Date(),
      })
      .where(eq(habitLogs.id, existing.id))
      .returning();
  } else {
    [saved] = await db
      .insert(habitLogs)
      .values({
        userId,
        habitId,
        date,
        value: nextValue.toFixed(2),
        targetSnapshot: targetNum.toFixed(2),
        completed: nextCompleted,
      })
      .returning();
  }

  return c.json({
    log: {
      ...saved!,
      value: Number(saved!.value),
      targetSnapshot: saved!.targetSnapshot ? Number(saved!.targetSnapshot) : null,
    },
  });
});
