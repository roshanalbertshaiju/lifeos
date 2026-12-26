import { Hono } from 'hono';
import { and, asc, eq, or, sql } from 'drizzle-orm';
import {
  createTargetSchema,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
  targets,
  updateTargetSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { isPgErrorCode, parseJsonBody, parseUuidParam } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const targetRoutes = new Hono<{ Variables: AuthVariables }>();

targetRoutes.get('/targets', async (c) => {
  const userId = c.get('userId');
  let weekKey = c.req.query('weekKey');
  let monthKey = c.req.query('monthKey');
  if (!weekKey || !monthKey) {
    const settings = await getOrCreateSettings(userId);
    const today = getLogicalDate(new Date(), settings.dayResetHour);
    weekKey = weekKey || getIsoWeekKey(today);
    monthKey = monthKey || getMonthKey(today);
  }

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
  const parsed = await parseJsonBody(c, createTargetSchema, {
    invalidMessage: 'Invalid target payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  let position = d.position;
  if (position === undefined) {
    const [row] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${targets.position}), 0)` })
      .from(targets)
      .where(eq(targets.userId, userId));
    position = Number(row?.maxPos ?? 0) + 1000;
  }

  try {
    const [created] = await db
      .insert(targets)
      .values({
        id: d.id,
        userId,
        title: d.title,
        periodType: d.periodType,
        periodKey: d.periodKey,
        completed: d.completed,
        position,
      })
      .returning();

    return c.json({ target: created }, 201);
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

targetRoutes.patch('/targets/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateTargetSchema, {
    invalidMessage: 'Invalid target update payload',
  });
  if (!parsed.ok) return parsed.response;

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
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const db = getDb();

  const [deleted] = await db
    .delete(targets)
    .where(and(eq(targets.id, id), eq(targets.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Target not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
