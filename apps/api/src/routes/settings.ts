import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { updateSettingsSchema, userSettings } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { parseJsonBody } from '../lib/http.js';
import type { AuthVariables } from '../middleware/auth.js';

export const settingsRoutes = new Hono<{ Variables: AuthVariables }>();

type UserSettingsRow = typeof userSettings.$inferSelect;
const SETTINGS_CACHE_TTL_MS = 60_000;
const SETTINGS_CACHE_MAX_SIZE = 256;
const settingsCache = new Map<string, { value: UserSettingsRow; expiresAt: number }>();
const settingsCacheVersions = new Map<string, number>();

export function invalidateSettingsCache(userId?: string) {
  if (userId) {
    settingsCache.delete(userId);
    settingsCacheVersions.set(userId, (settingsCacheVersions.get(userId) ?? 0) + 1);
  } else {
    settingsCache.clear();
    settingsCacheVersions.clear();
  }
}

function setSettingsCache(userId: string, value: UserSettingsRow, expectedVersion?: number) {
  if (expectedVersion !== undefined && (settingsCacheVersions.get(userId) ?? 0) !== expectedVersion) {
    return;
  }
  const now = Date.now();
  if (settingsCache.size >= SETTINGS_CACHE_MAX_SIZE && !settingsCache.has(userId)) {
    for (const [k, v] of settingsCache) {
      if (v.expiresAt <= now) settingsCache.delete(k);
    }
    if (settingsCache.size >= SETTINGS_CACHE_MAX_SIZE) {
      const oldest = settingsCache.keys().next().value;
      if (oldest) settingsCache.delete(oldest);
    }
  }
  settingsCache.set(userId, { value, expiresAt: now + SETTINGS_CACHE_TTL_MS });
}

export async function getOrCreateSettings(userId: string): Promise<UserSettingsRow> {
  const now = Date.now();
  const cached = settingsCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const version = settingsCacheVersions.get(userId) ?? 0;
  const db = getDb();
  const [existing] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  if (existing) {
    setSettingsCache(userId, existing, version);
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
  setSettingsCache(userId, result, version);
  return result;
}

settingsRoutes.get('/settings', async (c) => {
  const userId = c.get('userId');
  const settings = await getOrCreateSettings(userId);
  return c.json({ settings, authMode: c.get('authMode'), userEmail: c.get('userEmail') });
});

settingsRoutes.patch('/settings', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, updateSettingsSchema, {
    invalidMessage: 'Invalid settings payload',
  });
  if (!parsed.ok) return parsed.response;

  await getOrCreateSettings(userId);
  const db = getDb();
  const [updated] = await db
    .update(userSettings)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(userSettings.userId, userId))
    .returning();

  if (updated) {
    invalidateSettingsCache(userId);
    setSettingsCache(userId, updated);
  }
  return c.json({ settings: updated });
});
