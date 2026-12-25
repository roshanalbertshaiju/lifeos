import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { createTaskSchema, tasks, updateTaskSchema } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const taskRoutes = new Hono<{ Variables: AuthVariables }>();

taskRoutes.get('/tasks', async (c) => {
  const userId = c.get('userId');
  const status = c.req.query('status');
  const listName = c.req.query('list');
  const scheduledDate = c.req.query('scheduledDate');

  const conditions = [eq(tasks.userId, userId)];
  if (status === 'todo' || status === 'done' || status === 'dropped') {
    conditions.push(eq(tasks.status, status));
  }
  if (listName) {
    conditions.push(eq(tasks.listName, listName));
  }
  if (scheduledDate) {
    conditions.push(eq(tasks.scheduledDate, scheduledDate));
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .orderBy(asc(tasks.position), asc(tasks.createdAt));

  return c.json({ tasks: rows });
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

  // Enforce max 3 Top 3 tasks per scheduled date
  if (d.isTop3 && d.scheduledDate) {
    const existingTop3 = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.scheduledDate, d.scheduledDate),
          eq(tasks.isTop3, true),
        ),
      );
    if (existingTop3.length >= 3) {
      return c.json({ error: 'Daily Top 3 is capped at 3 tasks. Unpin one first.' }, 409);
    }
  }

  const existing = await db.select({ position: tasks.position }).from(tasks).where(eq(tasks.userId, userId));
  const maxPos = existing.reduce((m, r) => Math.max(m, r.position), 0);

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
  if (d.status === 'done' && current.status !== 'done') {
    patch.completedAt = new Date();
  } else if (d.status && d.status !== 'done') {
    patch.completedAt = null;
  }

  const [updated] = await db
    .update(tasks)
    .set(patch)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning();

  return c.json({ task: updated });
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
