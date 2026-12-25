import { Hono } from 'hono';
import { and, asc, eq, or } from 'drizzle-orm';
import {
  createTargetSchema,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
  targets,
  updateTargetSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const targetRoutes = new Hono<{ Variables: AuthVariables }>();

targetRoutes.get('/targets', async (c) => {
  const userId = c.get('userId');
  const settings = await getOrCreateSettings(userId);
  const today = getLogicalDate(new Date(), settings.dayResetHour);
  const weekKey = c.req.query('weekKey') || getIsoWeekKey(today);
  const monthKey = c.req.query('monthKey') || getMonthKey(today);

  const db = getDb();
  const rows = await db
    .select()
    .from(targets)
    .where(
      and(
        eq(targets.userId, userId),
        or(
          and(eq(targets.periodType, 'weekly'), eq(targets.periodKey, weekKey)),
          and(eq(targets.periodType, 'monthly'), eq(targets.periodKey, monthKey)),
        ),
      ),
    )
    .orderBy(asc(targets.position), asc(targets.createdAt));

  return c.json({
    weekKey,
    monthKey,
    weekly: rows.filter((r) => r.periodType === 'weekly'),
    monthly: rows.filter((r) => r.periodType === 'monthly'),
  });
});

targetRoutes.post('/targets', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = createTargetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid target payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const existing = await db
    .select({ position: targets.position })
    .from(targets)
    .where(eq(targets.userId, userId));
  const maxPos = existing.reduce((m, r) => Math.max(m, r.position), 0);

  const d = parsed.data;
  const [created] = await db
    .insert(targets)
    .values({
      id: d.id,
      userId,
      title: d.title,
      periodType: d.periodType,
      periodKey: d.periodKey,
      completed: d.completed,
      position: d.position ?? maxPos + 1000,
    })
    .returning();

  return c.json({ target: created }, 201);
});

targetRoutes.patch('/targets/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = await c.req.json();
  const parsed = updateTargetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid target update payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const [updated] = await db
    .update(targets)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(targets.id, id), eq(targets.userId, userId)))
    .returning();

  if (!updated) return c.json({ error: 'Target not found' }, 404);
  return c.json({ target: updated });
});

targetRoutes.delete('/targets/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();

  const [deleted] = await db
    .delete(targets)
    .where(and(eq(targets.id, id), eq(targets.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Target not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
