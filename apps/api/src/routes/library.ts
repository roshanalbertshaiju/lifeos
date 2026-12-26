import { Hono } from 'hono';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  createLibraryItemSchema,
  getLogicalDate,
  habitLogs,
  habits,
  libraryItems,
  updateLibraryItemSchema,
  updateLibraryProgressSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { isPgErrorCode, parseJsonBody, parseUuidParam } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const libraryRoutes = new Hono<{ Variables: AuthVariables }>();

libraryRoutes.get('/library', async (c) => {
  const userId = c.get('userId');
  const status = c.req.query('status');
  const type = c.req.query('type');

  const conditions = [eq(libraryItems.userId, userId)];
  if (status === 'reading' || status === 'completed' || status === 'queued' || status === 'dropped') {
    conditions.push(eq(libraryItems.status, status));
  }
  if (type === 'book' || type === 'webnovel' || type === 'article' || type === 'media') {
    conditions.push(eq(libraryItems.type, type));
  }

  const db = getDb();
  const items = await db
    .select()
    .from(libraryItems)
    .where(and(...conditions))
    .orderBy(desc(libraryItems.updatedAt));

  return c.json({ items });
});

libraryRoutes.post('/library', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, createLibraryItemSchema, {
    invalidMessage: 'Invalid library item payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  const settings = await getOrCreateSettings(userId);
  const today = getLogicalDate(new Date(), settings.dayResetHour);

  try {
    const [created] = await db
      .insert(libraryItems)
      .values({
        id: d.id,
        userId,
        title: d.title,
        author: d.author,
        type: d.type,
        status: d.status,
        progressCurrent: d.progressCurrent,
        progressTotal: d.progressTotal ?? null,
        progressUnit: d.progressUnit,
        url: d.url ? d.url : null,
        rating: d.rating ?? null,
        notesMd: d.notesMd,
        startedAt: d.startedAt ?? (d.status === 'reading' ? today : null),
        finishedAt: d.finishedAt ?? (d.status === 'completed' ? today : null),
      })
      .returning();

    return c.json({ item: created }, 201);
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

libraryRoutes.patch('/library/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateLibraryItemSchema, {
    invalidMessage: 'Invalid library update payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const [current] = await db
    .select()
    .from(libraryItems)
    .where(and(eq(libraryItems.id, id), eq(libraryItems.userId, userId)));
  if (!current) return c.json({ error: 'Library item not found' }, 404);

  const settings = await getOrCreateSettings(userId);
  const today = getLogicalDate(new Date(), settings.dayResetHour);

  const d = parsed.data;
  const patch: Record<string, unknown> = { ...d, updatedAt: new Date() };
  if (d.url !== undefined) patch.url = d.url ? d.url : null;
  if (d.status === 'reading' && !current.startedAt && d.startedAt === undefined) {
    patch.startedAt = today;
  }
  if (d.status === 'completed' && !current.finishedAt && d.finishedAt === undefined) {
    patch.finishedAt = today;
  }

  const [updated] = await db
    .update(libraryItems)
    .set(patch)
    .where(and(eq(libraryItems.id, id), eq(libraryItems.userId, userId)))
    .returning();

  return c.json({ item: updated });
});

libraryRoutes.post('/library/:id/progress', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateLibraryProgressSchema, {
    invalidMessage: 'Invalid progress payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const [current] = await db
    .select()
    .from(libraryItems)
    .where(and(eq(libraryItems.id, id), eq(libraryItems.userId, userId)));
  if (!current) return c.json({ error: 'Library item not found' }, 404);

  const settings = await getOrCreateSettings(userId);
  const today = parsed.data.date || getLogicalDate(new Date(), settings.dayResetHour);

  const rawNext =
    parsed.data.progressCurrent !== undefined
      ? parsed.data.progressCurrent
      : current.progressCurrent + (parsed.data.delta ?? 1);

  const clamped = Math.max(
    0,
    current.progressTotal ? Math.min(current.progressTotal, rawNext) : rawNext,
  );
  const reachedEnd = Boolean(current.progressTotal && clamped >= current.progressTotal);
  const nextStatus = reachedEnd
    ? 'completed'
    : current.status === 'queued' && clamped > 0
      ? 'reading'
      : current.status;

  const [updated] = await db
    .update(libraryItems)
    .set({
      progressCurrent: clamped,
      status: nextStatus,
      startedAt: current.startedAt ?? (clamped > 0 ? today : null),
      finishedAt: reachedEnd ? (current.finishedAt ?? today) : current.finishedAt,
      updatedAt: new Date(),
    })
    .where(and(eq(libraryItems.id, id), eq(libraryItems.userId, userId)))
    .returning();

  // Auto-fulfill any active habit with autoSource === 'reading' when progress increases
  if (clamped > current.progressCurrent) {
    const readingHabits = await db
      .select()
      .from(habits)
      .where(
        and(
          eq(habits.userId, userId),
          eq(habits.active, true),
          eq(habits.autoSource, 'reading'),
        ),
      );

    const now = new Date();
    for (const h of readingHabits) {
      const target = Number(h.targetValue ?? 1);
      await db
        .insert(habitLogs)
        .values({
          userId,
          habitId: h.id,
          date: today,
          value: target.toFixed(2),
          targetSnapshot: target.toFixed(2),
          completed: true,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [habitLogs.habitId, habitLogs.date],
          set: {
            value: sql`GREATEST(${habitLogs.value}, ${target.toFixed(2)}::numeric)`,
            targetSnapshot: target.toFixed(2),
            completed: true,
            updatedAt: now,
          },
          setWhere: eq(habitLogs.userId, userId),
        });
    }
  }

  return c.json({ item: updated });
});

libraryRoutes.delete('/library/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const db = getDb();

  const [deleted] = await db
    .delete(libraryItems)
    .where(and(eq(libraryItems.id, id), eq(libraryItems.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Library item not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
