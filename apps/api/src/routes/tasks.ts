import { Hono } from 'hono';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import {
  computeNextRecurrenceDate,
  createTaskSchema,
  getLogicalDate,
  projects,
  reorderTasksSchema,
  tasks,
  updateTaskSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const taskRoutes = new Hono<{ Variables: AuthVariables }>();

taskRoutes.get('/tasks', async (c) => {
  const userId = c.get('userId');
  const status = c.req.query('status');
  const listName = c.req.query('list');
  const scheduledDate = c.req.query('scheduledDate');
  const projectId = c.req.query('projectId');
  const includeDropped = c.req.query('includeDropped') === 'true';

  const conditions = [eq(tasks.userId, userId)];
  if (status === 'todo' || status === 'done' || status === 'dropped') {
    conditions.push(eq(tasks.status, status));
  } else if (!includeDropped) {
    conditions.push(ne(tasks.status, 'dropped'));
  }
  if (listName) {
    conditions.push(eq(tasks.listName, listName));
  }
  if (scheduledDate) {
    conditions.push(eq(tasks.scheduledDate, scheduledDate));
  }
  if (projectId) {
    conditions.push(eq(tasks.projectId, projectId));
  }

  const db = getDb();
  const [rows, projectRows] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(asc(tasks.position), asc(tasks.createdAt)),
    db.select({ id: projects.id, title: projects.title }).from(projects).where(eq(projects.userId, userId)),
  ]);

  const projectMap = new Map(projectRows.map((p) => [p.id, p.title]));
  const lists = Array.from(new Set(['Inbox', 'Work', 'Studies', 'Personal', ...rows.map((r) => r.listName)]));

  return c.json({
    tasks: rows.map((t) => ({
      ...t,
      projectTitle: t.projectId ? (projectMap.get(t.projectId) ?? null) : null,
    })),
    lists,
  });
});

taskRoutes.post('/tasks', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid task payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const d = parsed.data;

  // Run Top-3 cap check and max-position aggregate in parallel
  const [existingTop3, maxPosRows] = await Promise.all([
    d.isTop3 && d.scheduledDate
      ? db
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(
              eq(tasks.userId, userId),
              eq(tasks.scheduledDate, d.scheduledDate),
              eq(tasks.isTop3, true),
            ),
          )
      : Promise.resolve([]),
    d.position === undefined
      ? db
          .select({ maxPos: sql<number>`COALESCE(MAX(${tasks.position}), 0)` })
          .from(tasks)
          .where(eq(tasks.userId, userId))
      : Promise.resolve([]),
  ]);

  if (d.isTop3 && d.scheduledDate && existingTop3.length >= 3) {
    return c.json({ error: 'Daily Top 3 is capped at 3 tasks. Unpin one first.' }, 409);
  }

  const maxPos = Number(maxPosRows[0]?.maxPos ?? 0);

  const [created] = await db
    .insert(tasks)
    .values({
      id: d.id,
      userId,
      title: d.title,
      listName: d.listName,
      projectId: d.projectId ?? null,
      parentId: d.parentId ?? null,
      scheduledDate: d.scheduledDate ?? null,
      dueDate: d.dueDate ?? null,
      isTop3: d.isTop3,
      recurrenceRule: d.recurrenceRule ?? null,
      notesMd: d.notesMd,
      position: d.position ?? maxPos + 1000,
    })
    .returning();

  return c.json({ task: created }, 201);
});

taskRoutes.post('/tasks/reorder', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = reorderTasksSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid reorder payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const now = new Date();
  await Promise.all(
    parsed.data.items.map((item) =>
      db
        .update(tasks)
        .set({ position: item.position, updatedAt: now })
        .where(and(eq(tasks.id, item.id), eq(tasks.userId, userId))),
    ),
  );

  return c.json({ ok: true, updated: parsed.data.items.length });
});

taskRoutes.patch('/tasks/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = await c.req.json();
  const parsed = updateTaskSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid task update payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const [current] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
  if (!current) return c.json({ error: 'Task not found' }, 404);

  const d = parsed.data;
  const nextScheduled = d.scheduledDate !== undefined ? d.scheduledDate : current.scheduledDate;
  const nextTop3 = d.isTop3 !== undefined ? d.isTop3 : current.isTop3;

  if (nextTop3 && !current.isTop3 && nextScheduled) {
    const existingTop3 = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.scheduledDate, nextScheduled),
          eq(tasks.isTop3, true),
        ),
      );
    if (existingTop3.length >= 3) {
      return c.json({ error: 'Daily Top 3 is capped at 3 tasks. Unpin one first.' }, 409);
    }
  }

  const patch: Record<string, unknown> = { ...d, updatedAt: new Date() };
  const completingNow = d.status === 'done' && current.status !== 'done';
  if (completingNow) {
    patch.completedAt = new Date();
  } else if (d.status && d.status !== 'done') {
    patch.completedAt = null;
  }

  const [updated] = await db
    .update(tasks)
    .set(patch)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning();

  // Spawn next occurrence when completing a recurring task
  let spawnedTask = null;
  const activeRule = updated!.recurrenceRule;
  if (completingNow && activeRule) {
    const settings = await getOrCreateSettings(userId);
    const today = getLogicalDate(new Date(), settings.dayResetHour);
    const baseDate = updated!.scheduledDate || today;
    const nextDate = computeNextRecurrenceDate(activeRule, baseDate, today);
    if (nextDate) {
      const [createdNext] = await db
        .insert(tasks)
        .values({
          userId,
          title: updated!.title,
          listName: updated!.listName,
          projectId: updated!.projectId,
          parentId: updated!.parentId,
          scheduledDate: nextDate,
          dueDate: null,
          isTop3: false,
          recurrenceRule: activeRule,
          notesMd: updated!.notesMd,
          position: updated!.position + 50,
        })
        .returning();
      spawnedTask = createdNext;
    }
  }

  return c.json({ task: updated, spawnedTask });
});

taskRoutes.delete('/tasks/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();

  const [deleted] = await db
    .delete(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Task not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
