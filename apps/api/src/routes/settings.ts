import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { updateSettingsSchema, userSettings } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const settingsRoutes = new Hono<{ Variables: AuthVariables }>();

type UserSettingsRow = typeof userSettings.$inferSelect;
const SETTINGS_CACHE_TTL_MS = 60_000;
const settingsCache = new Map<string, { value: UserSettingsRow; expiresAt: number }>();

export function invalidateSettingsCache(userId?: string) {
  if (userId) settingsCache.delete(userId);
  else settingsCache.clear();
}

export async function getOrCreateSettings(userId: string): Promise<UserSettingsRow> {
  const now = Date.now();
  const cached = settingsCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const db = getDb();
  const [existing] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  if (existing) {
    settingsCache.set(userId, { value: existing, expiresAt: now + SETTINGS_CACHE_TTL_MS });
    return existing;
  }

  const [created] = await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing()
    .returning();

  const result =
    created ??
    (await db.select().from(userSettings).where(eq(userSettings.userId, userId)))[0]!;
  settingsCache.set(userId, { value: result, expiresAt: now + SETTINGS_CACHE_TTL_MS });
  return result;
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

  if (updated) {
    settingsCache.set(userId, { value: updated, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
  }
  return c.json({ settings: updated });
});
