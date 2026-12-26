import { createHash } from 'node:crypto';
import type { Context, Next } from 'hono';
import { createClient } from '@supabase/supabase-js';
import { uuidSchema } from '@daily-os/shared';

export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001';

export type AuthVariables = {
  userId: string;
  userEmail: string | null;
  authMode: 'supabase' | 'dev-bypass';
};

interface CachedAuthEntry {
  userId: string;
  userEmail: string | null;
  expiresAtMs: number;
}

const TOKEN_CACHE_TTL_MS = 60_000;
const TOKEN_CACHE_MAX_SIZE = 256;
const tokenCache = new Map<string, CachedAuthEntry>();

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

function getJwtExpMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

let supabaseClient: ReturnType<typeof createClient> | null = null;
let supabaseClientConfigKey = '';

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const configKey = `${url}|${key}`;
  if (!supabaseClient || supabaseClientConfigKey !== configKey) {
    supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    supabaseClientConfigKey = configKey;
  }
  return supabaseClient;
}

function getDevUserId(): string {
  const raw = process.env.DEV_USER_ID?.trim();
  if (raw && uuidSchema.safeParse(raw).success) return raw;
  return DEV_USER_ID;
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
      c.set('userId', getDevUserId());
      c.set('userEmail', 'local@daily-os.dev');
      c.set('authMode', 'dev-bypass');
      return next();
    }
    return c.json({ error: 'Authentication is not configured on the server.' }, 503);
  }

  const header = c.req.header('Authorization');
  const bearerMatch = header ? /^bearer\s+(.*)$/i.exec(header.trim()) : null;
  if (!bearerMatch) {
    if (isDevBypassEnabled()) {
      c.set('userId', getDevUserId());
      c.set('userEmail', 'local@daily-os.dev');
      c.set('authMode', 'dev-bypass');
      return next();
    }
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const token = bearerMatch[1]?.trim() ?? '';
  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const cacheKey = hashToken(token);
  const now = Date.now();
  const cached = tokenCache.get(cacheKey);

  let userId: string;
  let userEmail: string | null;

  if (cached && cached.expiresAtMs > now) {
    userId = cached.userId;
    userEmail = cached.userEmail;
  } else {
    if (cached) tokenCache.delete(cacheKey);
    let data: { user: { id: string; email?: string | null } | null };
    let error: unknown;
    try {
      const res = await supabase.auth.getUser(token);
      data = res.data;
      error = res.error;
    } catch {
      return c.json({ error: 'Authentication service temporarily unavailable' }, 503);
    }
    if (error || !data.user) {
      return c.json({ error: 'Invalid or expired session token' }, 401);
    }

    userId = data.user.id;
    userEmail = data.user.email ?? null;

    const jwtExpMs = getJwtExpMs(token);
    const ttlExp = now + TOKEN_CACHE_TTL_MS;
    const expiresAtMs = jwtExpMs ? Math.min(ttlExp, jwtExpMs - 2_000) : ttlExp;
    if (expiresAtMs > now) {
      if (tokenCache.size >= TOKEN_CACHE_MAX_SIZE) {
        for (const [k, v] of tokenCache) {
          if (v.expiresAtMs <= now) tokenCache.delete(k);
        }
        if (tokenCache.size >= TOKEN_CACHE_MAX_SIZE) {
          const oldestKey = tokenCache.keys().next().value;
          if (oldestKey) tokenCache.delete(oldestKey);
        }
      }
      tokenCache.set(cacheKey, { userId, userEmail, expiresAtMs });
    }
  }

  const allowedEmail = process.env.ALLOWED_USER_EMAIL?.trim().toLowerCase();
  if (allowedEmail && userEmail?.toLowerCase() !== allowedEmail) {
    return c.json({ error: 'Forbidden: single-user access restricted' }, 403);
  }

  c.set('userId', userId);
  c.set('userEmail', userEmail);
  c.set('authMode', 'supabase');
  return next();
}
