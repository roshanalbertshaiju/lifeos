import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
let runtimeUrl: string | undefined;
let runtimePublishableKey: string | undefined;
let cachedAccessToken: string | null = null;
let tokenHydrated = false;

const RUNTIME_CONFIG_KEY = 'daily-os-runtime-config-v1';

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
  if (url && !runtimeUrl) runtimeUrl = url;
  if (publishableKey && !runtimePublishableKey) runtimePublishableKey = publishableKey;
}

export function syncCachedSession(session: Session | null) {
  cachedAccessToken = session?.access_token ?? null;
  tokenHydrated = true;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || runtimeUrl;
  const key =
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || runtimePublishableKey;
  if (!url || !key) return null;
  if (!client) {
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

export async function getAccessToken(): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  if (tokenHydrated) return cachedAccessToken;
  const { data } = await supabase.auth.getSession();
  cachedAccessToken = data.session?.access_token ?? null;
  tokenHydrated = true;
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
