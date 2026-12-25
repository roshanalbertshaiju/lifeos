import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { updateSettingsSchema, userSettings } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const settingsRoutes = new Hono<{ Variables: AuthVariables }>();

export async function getOrCreateSettings(userId: string) {
  const db = getDb();
  const [existing] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  if (existing) return existing;

  const [created] = await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing()
    .returning();

  if (created) return created;
  const [refetched] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  return refetched!;
}

settingsRoutes.get('/settings', async (c) => {
  const userId = c.get('userId');
  const settings = await getOrCreateSettings(userId);
  return c.json({ settings, authMode: c.get('authMode'), userEmail: c.get('userEmail') });
});

settingsRoutes.patch('/settings', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid settings payload', issues: parsed.error.issues }, 400);
  }

  await getOrCreateSettings(userId);
  const db = getDb();
  const [updated] = await db
    .update(userSettings)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(userSettings.userId, userId))
    .returning();

  return c.json({ settings: updated });
});
