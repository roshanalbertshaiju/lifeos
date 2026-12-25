import { Hono } from 'hono';
import { getDriverMode } from '../db/client.js';
import { isDevBypassEnabled } from '../middleware/auth.js';

export const healthRoutes = new Hono();

healthRoutes.get('/health', (c) => {
  return c.json({
    ok: true,
    driver: getDriverMode(),
    authMode: isDevBypassEnabled()
      ? 'dev-bypass'
      : process.env.SUPABASE_URL
        ? 'supabase'
        : 'unconfigured',
    timestamp: new Date().toISOString(),
  });
});
