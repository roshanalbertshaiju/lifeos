import { Hono } from 'hono';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import {
  computeNextRecurrenceDate,
  createTaskSchema,
  getLogicalDate,
  isoDateSchema,
  projects,
  reorderTasksSchema,
  tasks,
  updateTaskSchema,
  uuidSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { isPgErrorCode, parseJsonBody, parseUuidParam } from '../lib/http.js';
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
    if (!isoDateSchema.safeParse(scheduledDate).success) {
      return c.json({ error: 'Invalid scheduledDate' }, 400);
    }
    conditions.push(eq(tasks.scheduledDate, scheduledDate));
  }
  if (projectId) {
    if (!uuidSchema.safeParse(projectId).success) {
      return c.json({ error: 'Invalid projectId' }, 400);
    }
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
  const parsed = await parseJsonBody(c, createTaskSchema, {
    invalidMessage: 'Invalid task payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;

  // Verify foreign key ownership before insert (prevents cross-user linking & 23503/500)
  if (d.projectId) {
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, d.projectId), eq(projects.userId, userId)));
    if (!proj) return c.json({ error: 'Invalid projectId' }, 400);
  }
  if (d.parentId) {
    const [parent] = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, d.parentId), eq(tasks.userId, userId)));
    if (!parent) return c.json({ error: 'Invalid parentId' }, 400);
  }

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
              ne(tasks.status, 'dropped'),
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

  try {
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
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

taskRoutes.post('/tasks/reorder', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, reorderTasksSchema, {
    invalidMessage: 'Invalid reorder payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const now = new Date();
  let updatedCount = 0;
  await db.transaction(async (tx) => {
    for (const item of parsed.data.items) {
      const updated = await tx
        .update(tasks)
        .set({ position: item.position, updatedAt: now })
        .where(and(eq(tasks.id, item.id), eq(tasks.userId, userId)))
        .returning();
      updatedCount += updated.length;
    }
  });

  return c.json({ ok: true, updated: updatedCount });
});

taskRoutes.patch('/tasks/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateTaskSchema, {
    invalidMessage: 'Invalid task update payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const [current] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
  if (!current) return c.json({ error: 'Task not found' }, 404);

  const d = parsed.data;
  if (d.projectId) {
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, d.projectId), eq(projects.userId, userId)));
    if (!proj) return c.json({ error: 'Invalid projectId' }, 400);
  }
  if (d.parentId) {
    if (d.parentId === id) {
      return c.json({ error: 'A task cannot be its own parent' }, 400);
    }
    const [parent] = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, d.parentId), eq(tasks.userId, userId)));
    if (!parent) return c.json({ error: 'Invalid parentId' }, 400);
  }

  const nextScheduled = d.scheduledDate !== undefined ? d.scheduledDate : current.scheduledDate;
  const nextTop3 = d.isTop3 !== undefined ? d.isTop3 : current.isTop3;
  const nextStatus = d.status !== undefined ? d.status : current.status;
  const needsTop3Check =
    nextTop3 &&
    nextStatus !== 'dropped' &&
    Boolean(nextScheduled) &&
    (!current.isTop3 || current.scheduledDate !== nextScheduled || current.status === 'dropped');

  if (needsTop3Check && nextScheduled) {
    const existingTop3 = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.scheduledDate, nextScheduled),
          eq(tasks.isTop3, true),
          ne(tasks.status, 'dropped'),
          ne(tasks.id, id),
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

  const settings = completingNow ? await getOrCreateSettings(userId) : null;
  const { updated, spawnedTask } = await db.transaction(async (tx) => {
    const [savedTask] = await tx
      .update(tasks)
      .set(patch)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning();

    let nextSpawn = null;
    const activeRule = savedTask!.recurrenceRule;
    if (completingNow && activeRule && settings) {
      const today = getLogicalDate(new Date(), settings.dayResetHour);
      const baseDate = savedTask!.scheduledDate || today;
      const nextDate = computeNextRecurrenceDate(activeRule, baseDate, today);
      if (nextDate) {
        const [createdNext] = await tx
          .insert(tasks)
          .values({
            userId,
            title: savedTask!.title,
            listName: savedTask!.listName,
            projectId: savedTask!.projectId,
            parentId: savedTask!.parentId,
            scheduledDate: nextDate,
            dueDate: null,
            isTop3: false,
            recurrenceRule: activeRule,
            notesMd: savedTask!.notesMd,
            position: savedTask!.position + 50,
          })
          .returning();
        nextSpawn = createdNext ?? null;
      }
    }
    return { updated: savedTask, spawnedTask: nextSpawn };
  });

  return c.json({ task: updated, spawnedTask });
});

taskRoutes.delete('/tasks/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const db = getDb();

  const [deleted] = await db
    .delete(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Task not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
