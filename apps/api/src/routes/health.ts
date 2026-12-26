import { Hono } from 'hono';
import { getDriverMode } from '../db/client.js';
import { isDevBypassEnabled } from '../middleware/auth.js';
import { isGeminiConfigured } from '../services/geminiCoach.js';

export const healthRoutes = new Hono();

healthRoutes.get('/health', (c) => {
  const authMode = isDevBypassEnabled()
    ? 'dev-bypass'
    : process.env.SUPABASE_URL
      ? 'supabase'
      : 'unconfigured';

  return c.json({
    ok: true,
    driver: getDriverMode(),
    authMode,
    aiConfigured: isGeminiConfigured(),
    // Public client-safe Supabase config (never exposes service/secret keys)
    supabaseUrl: process.env.SUPABASE_URL || null,
    supabasePublishableKey:
      process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || null,
    timestamp: new Date().toISOString(),
  });
});
