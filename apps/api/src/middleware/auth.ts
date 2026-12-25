import type { Context, Next } from 'hono';
import { createClient } from '@supabase/supabase-js';

export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001';

export type AuthVariables = {
  userId: string;
  userEmail: string | null;
  authMode: 'supabase' | 'dev-bypass';
};

let supabaseClient: ReturnType<typeof createClient> | null = null;

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

export function isDevBypassEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (process.env.SUPABASE_URL && process.env.DEV_AUTH_BYPASS !== 'true') return false;
  return process.env.DEV_AUTH_BYPASS !== 'false';
}

export async function authMiddleware(c: Context<{ Variables: AuthVariables }>, next: Next) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    if (isDevBypassEnabled()) {
      c.set('userId', process.env.DEV_USER_ID || DEV_USER_ID);
      c.set('userEmail', 'local@daily-os.dev');
      c.set('authMode', 'dev-bypass');
      return next();
    }
    return c.json({ error: 'Authentication is not configured on the server.' }, 503);
  }

  const header = c.req.header('Authorization');
  if (!header?.startsWith('Bearer ')) {
    if (isDevBypassEnabled()) {
      c.set('userId', process.env.DEV_USER_ID || DEV_USER_ID);
      c.set('userEmail', 'local@daily-os.dev');
      c.set('authMode', 'dev-bypass');
      return next();
    }
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const token = header.slice('Bearer '.length).trim();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return c.json({ error: 'Invalid or expired session token' }, 401);
  }

  const allowedEmail = process.env.ALLOWED_USER_EMAIL?.trim().toLowerCase();
  if (allowedEmail && data.user.email?.toLowerCase() !== allowedEmail) {
    return c.json({ error: 'Forbidden: single-user access restricted' }, 403);
  }

  c.set('userId', data.user.id);
  c.set('userEmail', data.user.email ?? null);
  c.set('authMode', 'supabase');
  return next();
}
