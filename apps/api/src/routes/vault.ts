import { Hono } from 'hono';
import { desc, eq } from 'drizzle-orm';
import { createVaultNoteSchema, vaultNotes } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const vaultRoutes = new Hono<{ Variables: AuthVariables }>();

vaultRoutes.get('/vault', async (c) => {
  const userId = c.get('userId');
  const db = getDb();
  const notes = await db
    .select()
    .from(vaultNotes)
    .where(eq(vaultNotes.userId, userId))
    .orderBy(desc(vaultNotes.pinned), desc(vaultNotes.updatedAt));

  return c.json({ notes });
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
      tags: d.tags,
      url: d.url ?? null,
      pinned: d.pinned,
    })
    .returning();

  return c.json({ note: created }, 201);
});
