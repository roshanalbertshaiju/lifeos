import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
let clientUrl: string | undefined;
let clientKey: string | undefined;
let runtimeUrl: string | undefined;
let runtimePublishableKey: string | undefined;
let cachedAccessToken: string | null = null;
let cachedExpiresAtMs: number | null = null;
let tokenHydrated = false;
let inflightSessionHydration: Promise<void> | null = null;
let inflightRefresh: Promise<string | null> | null = null;

const RUNTIME_CONFIG_KEY = 'daily-os-runtime-config-v1';
const TOKEN_REFRESH_SKEW_MS = 30_000;

export interface CachedRuntimeConfig {
  ok: boolean;
  driver: 'pglite' | 'postgres';
  authMode: string;
  supabaseUrl?: string | null;
  supabasePublishableKey?: string | null;
}

export function loadCachedRuntimeConfig(): CachedRuntimeConfig | undefined {
  try {
    const raw = localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedRuntimeConfig;
    if (parsed && typeof parsed.ok === 'boolean' && typeof parsed.authMode === 'string') {
      configureSupabaseRuntime(parsed.supabaseUrl, parsed.supabasePublishableKey);
      return parsed;
    }
  } catch {
    // ignore corrupted cache
  }
  return undefined;
}

export function saveCachedRuntimeConfig(config: CachedRuntimeConfig) {
  configureSupabaseRuntime(config.supabaseUrl, config.supabasePublishableKey);
  try {
    localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function configureSupabaseRuntime(url?: string | null, publishableKey?: string | null) {
  const nextUrl = url?.trim() || undefined;
  const nextKey = publishableKey?.trim() || undefined;
  const changed =
    (nextUrl && nextUrl !== runtimeUrl) || (nextKey && nextKey !== runtimePublishableKey);
  if (nextUrl) runtimeUrl = nextUrl;
  if (nextKey) runtimePublishableKey = nextKey;
  if (changed && client && (clientUrl !== runtimeUrl || clientKey !== runtimePublishableKey)) {
    client = null;
    tokenHydrated = false;
    cachedAccessToken = null;
    cachedExpiresAtMs = null;
  }
}

export function syncCachedSession(session: Session | null) {
  cachedAccessToken = session?.access_token ?? null;
  cachedExpiresAtMs = session?.expires_at ? session.expires_at * 1000 : null;
  tokenHydrated = true;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || runtimeUrl;
  const key =
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || runtimePublishableKey;
  if (!url || !key) return null;
  if (!client || clientUrl !== url || clientKey !== key) {
    clientUrl = url;
    clientKey = key;
    client = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export async function refreshAccessToken(): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  if (inflightRefresh) return inflightRefresh;

  inflightRefresh = (async () => {
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data.session) {
        cachedAccessToken = null;
        cachedExpiresAtMs = null;
        return null;
      }
      syncCachedSession(data.session);
      return data.session.access_token;
    } catch {
      cachedAccessToken = null;
      cachedExpiresAtMs = null;
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export async function getAccessToken(options?: { forceRefresh?: boolean }): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  if (options?.forceRefresh) {
    return refreshAccessToken();
  }
  if (!tokenHydrated) {
    if (!inflightSessionHydration) {
      inflightSessionHydration = supabase.auth
        .getSession()
        .then(({ data }) => {
          syncCachedSession(data.session ?? null);
        })
        .catch(() => {
          syncCachedSession(null);
        })
        .finally(() => {
          inflightSessionHydration = null;
        });
    }
    await inflightSessionHydration;
  }
  if (
    cachedAccessToken &&
    cachedExpiresAtMs != null &&
    Date.now() >= cachedExpiresAtMs - TOKEN_REFRESH_SKEW_MS
  ) {
    return refreshAccessToken();
  }
  return cachedAccessToken;
}

export async function signInWithEmail(email: string, password: string) {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new Error('Supabase auth is not configured.');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  syncCachedSession(data.session ?? null);
  return data;
}

export async function signUpWithEmail(email: string, password: string) {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new Error('Supabase auth is not configured.');
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: window.location.origin,
    },
  });
  if (error) throw error;
  syncCachedSession(data.session ?? null);
  return data;
}

export async function signOutSupabase() {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return;
  syncCachedSession(null);
  await supabase.auth.signOut();
}
