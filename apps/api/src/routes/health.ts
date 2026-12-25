import { Hono } from 'hono';
import { getDriverMode } from '../db/client.js';
import { isDevBypassEnabled } from '../middleware/auth.js';

export const healthRoutes = new Hono();

healthRoutes.get('/health', (c) => {
  return c.json({
    ok: true,
    driver: getDriverMode(),
    authMode: process.env.SUPABASE_URL ? 'supabase' : isDevBypassEnabled() ? 'dev-bypass' : 'unconfigured',
    timestamp: new Date().toISOString(),
  });
});
