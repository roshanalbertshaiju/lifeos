import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { schema } from '@daily-os/shared';

export type AppDb = PostgresJsDatabase<typeof schema> | PgliteDatabase<typeof schema>;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../../');

let dbInstance: AppDb | null = null;
let postgresClient: ReturnType<typeof postgres> | null = null;
let pgliteClient: PGlite | null = null;
let driverMode: 'postgres' | 'pglite' = 'pglite';
let initPromise: Promise<void> | null = null;
let lastDbCheck: { ok: boolean; checkedAt: number; error?: string } | null = null;
const DB_CHECK_CACHE_MS = 15_000;

export function getDriverMode(): 'postgres' | 'pglite' {
  return process.env.DATABASE_URL ? 'postgres' : driverMode;
}

export function getDb(): AppDb {
  if (dbInstance) return dbInstance;

  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    driverMode = 'postgres';
    // Supabase Supavisor Transaction Pooler (port 6543) requires prepare: false.
    // On Vercel serverless, cap max connections per instance to 1 so concurrent
    // functions do not exhaust pooler limits.
    const isLocal = databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const maxConns = Number(process.env.DB_POOL_MAX) || (isServerless ? 1 : 5);
    postgresClient = postgres(databaseUrl, {
      prepare: false,
      max: maxConns,
      idle_timeout: 20,
      connect_timeout: 10,
      max_lifetime: 60 * 30,
      ssl: isLocal ? false : 'require',
    });
    dbInstance = drizzlePostgres(postgresClient, { schema });
    return dbInstance;
  }

  throw new Error('Local PGlite database not initialized yet. Ensure ensureDbReady() has been awaited.');
}

/**
 * Lightweight connectivity check (SELECT 1) cached for 15s unless `force` is true.
 */
export async function checkDbConnectivity(
  options?: { force?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const now = Date.now();
  if (!options?.force && lastDbCheck && now - lastDbCheck.checkedAt < DB_CHECK_CACHE_MS) {
    return { ok: lastDbCheck.ok, error: lastDbCheck.error };
  }

  if (process.env.DATABASE_URL) {
    try {
      getDb();
      if (!postgresClient) {
        return { ok: false, error: 'Postgres client unavailable' };
      }
      await postgresClient`SELECT 1`;
      lastDbCheck = { ok: true, checkedAt: now };
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Database connection failed';
      lastDbCheck = { ok: false, checkedAt: now, error: msg };
      return { ok: false, error: msg };
    }
  }

  // Local PGlite mode
  try {
    await ensureDbReady();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Local database initialization failed';
    return { ok: false, error: msg };
  }
}

export async function closeDb(): Promise<void> {
  if (postgresClient) {
    await postgresClient.end({ timeout: 5 });
    postgresClient = null;
  }
  if (pgliteClient) {
    await pgliteClient.close();
    pgliteClient = null;
  }
  dbInstance = null;
  initPromise = null;
  lastDbCheck = null;
}

/**
 * Ensures tables exist when using local PGlite (zero-setup dev & tests).
 * Dynamically imports PGlite ONLY when DATABASE_URL is absent so Vercel
 * serverless functions using Supabase Postgres never bundle/load PGlite WASM.
 */
export async function ensureDbReady(): Promise<void> {
  if (process.env.DATABASE_URL) {
    getDb();
    return;
  }

  if (initPromise) return initPromise;

  initPromise = (async () => {
    driverMode = 'pglite';
    const [{ PGlite: PGliteCtor }, { drizzle: drizzlePglite }] = await Promise.all([
      import('@electric-sql/pglite'),
      import('drizzle-orm/pglite'),
    ]);

    let dataDir: string | undefined =
      process.env.PGLITE_DATA_DIR === 'memory'
        ? undefined
        : process.env.PGLITE_DATA_DIR || path.join(repoRoot, '.local-pgdata');

    if (dataDir) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
      } catch {
        // Fallback to in-memory PGlite on read-only serverless filesystems
        dataDir = undefined;
      }
    }

    pgliteClient = new PGliteCtor(dataDir);
    dbInstance = drizzlePglite(pgliteClient, { schema });
    await pgliteClient.waitReady;

    // Quick check if core tables already exist
    const check = await pgliteClient.query<{ exists: string | null }>(
      `SELECT to_regclass('public.daily_logs') AS exists;`,
    );
    if (check.rows[0]?.exists) {
      await pgliteClient.exec(
        `ALTER TABLE "daily_logs" ADD COLUMN IF NOT EXISTS "water_ml" integer;
         ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "water_target_ml" integer DEFAULT 2500 NOT NULL;
         ALTER TABLE "daily_logs" ADD COLUMN IF NOT EXISTS "morning_brief_json" jsonb;
         CREATE TABLE IF NOT EXISTS "weekly_resets" (
           "user_id" uuid NOT NULL,
           "week_key" text NOT NULL,
           "ai_summary" text DEFAULT '' NOT NULL,
           "top_win" text DEFAULT '' NOT NULL,
           "top_blocker" text DEFAULT '' NOT NULL,
           "sealed_at" timestamp with time zone,
           "created_at" timestamp with time zone DEFAULT now() NOT NULL,
           "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
           CONSTRAINT "weekly_resets_user_id_week_key_pk" PRIMARY KEY("user_id","week_key")
         );
         CREATE INDEX IF NOT EXISTS "idx_weekly_resets_user_sealed" ON "weekly_resets" USING btree ("user_id","sealed_at");
         CREATE TABLE IF NOT EXISTS "ai_usage_daily" (
           "user_id" uuid NOT NULL,
           "date" date NOT NULL,
           "requests_used" integer DEFAULT 0 NOT NULL,
           "input_tokens" integer DEFAULT 0 NOT NULL,
           "output_tokens" integer DEFAULT 0 NOT NULL,
           "total_tokens" integer DEFAULT 0 NOT NULL,
           "last_rate_limited_at" timestamp with time zone,
           "created_at" timestamp with time zone DEFAULT now() NOT NULL,
           "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
           CONSTRAINT "ai_usage_daily_user_id_date_pk" PRIMARY KEY("user_id","date")
         );
         CREATE INDEX IF NOT EXISTS "idx_ai_usage_daily_user_date" ON "ai_usage_daily" USING btree ("user_id","date");`,
      );
      return;
    }

    const drizzleDir = path.join(repoRoot, 'drizzle');
    const sqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => /^\d+_.*\.sql$/.test(f) && !f.includes('supabase_rls'))
      .sort();

    for (const file of sqlFiles) {
      const content = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
      const statements = content
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean);

      for (const stmt of statements) {
        await pgliteClient.exec(stmt);
      }
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export async function resetTestDb(): Promise<void> {
  if (pgliteClient) {
    await pgliteClient.close();
  }
  pgliteClient = null;
  dbInstance = null;
  initPromise = null;
  const { invalidateSettingsCache } = await import('../routes/settings.js');
  const { invalidateCoachContextCache } = await import('../services/coachContext.js');
  invalidateSettingsCache();
  invalidateCoachContextCache();
}
