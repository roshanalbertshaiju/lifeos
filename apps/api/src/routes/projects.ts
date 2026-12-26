import { Hono } from 'hono';
import { and, asc, eq, ne } from 'drizzle-orm';
import {
  createProjectSchema,
  projects,
  tasks,
  updateProjectSchema,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { isPgErrorCode, parseJsonBody, parseUuidParam } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';

export const projectRoutes = new Hono<{ Variables: AuthVariables }>();

projectRoutes.get('/projects', async (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const [projectRows, taskRows] = await Promise.all([
    db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId))
      .orderBy(asc(projects.status), asc(projects.deadline), asc(projects.createdAt)),
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), ne(tasks.status, 'dropped')))
      .orderBy(asc(tasks.position), asc(tasks.createdAt)),
  ]);

  const tasksByProject = new Map<string, typeof taskRows>();
  for (const t of taskRows) {
    if (!t.projectId) continue;
    const list = tasksByProject.get(t.projectId) ?? [];
    list.push(t);
    tasksByProject.set(t.projectId, list);
  }

  return c.json({
    projects: projectRows.map((p) => {
      const linked = tasksByProject.get(p.id) ?? [];
      const doneCount = linked.filter((t) => t.status === 'done').length;
      return {
        ...p,
        totalTasks: linked.length,
        doneTasks: doneCount,
        tasks: linked,
      };
    }),
  });
});

projectRoutes.post('/projects', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, createProjectSchema, {
    invalidMessage: 'Invalid project payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  try {
    const [created] = await db
      .insert(projects)
      .values({
        id: d.id,
        userId,
        title: d.title,
        category: d.category,
        status: d.status,
        deadline: d.deadline ?? null,
        notesMd: d.notesMd,
      })
      .returning();

    return c.json({ project: { ...created!, totalTasks: 0, doneTasks: 0, tasks: [] } }, 201);
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

projectRoutes.patch('/projects/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateProjectSchema, {
    invalidMessage: 'Invalid project update payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const [updated] = await db
    .update(projects)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(projects.id, id), eq(projects.userId, userId)))
    .returning();

  if (!updated) return c.json({ error: 'Project not found' }, 404);
  return c.json({ project: updated });
});

projectRoutes.delete('/projects/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const db = getDb();

  const [deleted] = await db
    .delete(projects)
    .where(and(eq(projects.id, id), eq(projects.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Project not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
