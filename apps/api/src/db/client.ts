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
let pgliteClient: PGlite | null = null;
let driverMode: 'postgres' | 'pglite' = 'pglite';
let initPromise: Promise<void> | null = null;

export function getDriverMode(): 'postgres' | 'pglite' {
  return process.env.DATABASE_URL ? 'postgres' : driverMode;
}

export function getDb(): AppDb {
  if (dbInstance) return dbInstance;

  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    driverMode = 'postgres';
    // Supabase Supavisor Transaction Pooler (port 6543) requires prepare: false
    const isLocal = databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
    const client = postgres(databaseUrl, {
      prepare: false,
      max: 5,
      ssl: isLocal ? false : 'require',
    });
    dbInstance = drizzlePostgres(client, { schema });
    return dbInstance;
  }

  throw new Error('Local PGlite database not initialized yet. Ensure ensureDbReady() has been awaited.');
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
         ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "water_target_ml" integer DEFAULT 2500 NOT NULL;`,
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
  })();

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
  invalidateSettingsCache();
}
