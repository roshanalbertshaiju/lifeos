import { Hono } from 'hono';
import { and, desc, eq, ne } from 'drizzle-orm';
import {
  createVaultNoteSchema,
  dailyLogs,
  updateVaultNoteSchema,
  vaultNotes,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const vaultRoutes = new Hono<{ Variables: AuthVariables }>();

vaultRoutes.get('/vault', async (c) => {
  const userId = c.get('userId');
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const tag = (c.req.query('tag') || '').trim().toLowerCase();

  const db = getDb();
  const [allNotes, scratchpadRows] = await Promise.all([
    db
      .select()
      .from(vaultNotes)
      .where(eq(vaultNotes.userId, userId))
      .orderBy(desc(vaultNotes.pinned), desc(vaultNotes.updatedAt)),
    db
      .select({
        date: dailyLogs.date,
        scratchpadMd: dailyLogs.scratchpadMd,
        reflectionWin: dailyLogs.reflectionWin,
        updatedAt: dailyLogs.updatedAt,
      })
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), ne(dailyLogs.scratchpadMd, '')))
      .orderBy(desc(dailyLogs.date))
      .limit(90),
  ]);

  const allTags = Array.from(
    new Set(allNotes.flatMap((n) => n.tags.map((t) => t.toLowerCase()))),
  ).sort();

  const filteredNotes = allNotes.filter((n) => {
    if (tag && !n.tags.some((t) => t.toLowerCase() === tag)) return false;
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.contentMd.toLowerCase().includes(q) ||
      (n.url && n.url.toLowerCase().includes(q)) ||
      n.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const scratchpads = scratchpadRows.filter((s) => {
    if (tag) return false; // tags apply to vault notes
    if (!q) return true;
    return (
      s.date.includes(q) ||
      s.scratchpadMd.toLowerCase().includes(q) ||
      s.reflectionWin.toLowerCase().includes(q)
    );
  });

  return c.json({
    notes: filteredNotes,
    scratchpads,
    allTags,
  });
});

vaultRoutes.post('/vault', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = createVaultNoteSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid vault note payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const d = parsed.data;
  const [created] = await db
    .insert(vaultNotes)
    .values({
      id: d.id,
      userId,
      title: d.title,
      contentMd: d.contentMd,
      tags: d.tags.map((t) => t.replace(/^#/, '').toLowerCase()),
      url: d.url ? d.url : null,
      pinned: d.pinned,
    })
    .returning();

  return c.json({ note: created }, 201);
});

vaultRoutes.patch('/vault/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = await c.req.json();
  const parsed = updateVaultNoteSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid vault note update payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const d = parsed.data;
  const patch: Record<string, unknown> = { ...d, updatedAt: new Date() };
  if (d.url !== undefined) patch.url = d.url ? d.url : null;
  if (d.tags !== undefined) patch.tags = d.tags.map((t) => t.replace(/^#/, '').toLowerCase());

  const [updated] = await db
    .update(vaultNotes)
    .set(patch)
    .where(and(eq(vaultNotes.id, id), eq(vaultNotes.userId, userId)))
    .returning();

  if (!updated) return c.json({ error: 'Vault note not found' }, 404);
  return c.json({ note: updated });
});

vaultRoutes.delete('/vault/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();

  const [deleted] = await db
    .delete(vaultNotes)
    .where(and(eq(vaultNotes.id, id), eq(vaultNotes.userId, userId)))
    .returning();

  if (!deleted) return c.json({ error: 'Vault note not found' }, 404);
  return c.json({ ok: true, id: deleted.id });
});
