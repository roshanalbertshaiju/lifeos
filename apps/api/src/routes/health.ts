import { Hono } from 'hono';
import { checkDbConnectivity, getDriverMode } from '../db/client.js';
import { isDevBypassEnabled } from '../middleware/auth.js';
import { isGeminiConfigured } from '../services/geminiCoach.js';

export const healthRoutes = new Hono();

healthRoutes.get('/health', async (c) => {
  const authMode = isDevBypassEnabled()
    ? 'dev-bypass'
    : process.env.SUPABASE_URL
      ? 'supabase'
      : 'unconfigured';

  const forceDbProbe = c.req.query('db') === '1';
  const dbCheck = await checkDbConnectivity({ force: forceDbProbe });

  const body = {
    ok: dbCheck.ok,
    driver: getDriverMode(),
    dbReachable: dbCheck.ok,
    authMode,
    aiConfigured: isGeminiConfigured(),
    // Public client-safe Supabase config (never exposes service/secret keys)
    supabaseUrl: process.env.SUPABASE_URL || null,
    supabasePublishableKey:
      process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || null,
    timestamp: new Date().toISOString(),
  };

  return c.json(body, dbCheck.ok ? 200 : 503);
});
