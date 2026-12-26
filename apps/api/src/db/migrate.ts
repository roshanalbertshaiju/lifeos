import '../env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { ensureDbReady, getDriverMode } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../../');

async function runMigrations() {
  if (getDriverMode() === 'pglite') {
    await ensureDbReady();
    console.log('[db:migrate] Local PGlite schema is ready.');
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for Postgres migration');

  const isLocal = databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 15,
    ssl: isLocal ? false : 'require',
  });
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS "daily_os_migrations" (
        "name" text PRIMARY KEY,
        "applied_at" timestamptz NOT NULL DEFAULT now()
      );
    `;
    // Lock down ledger table under Supabase RLS so PostgREST anon/authenticated cannot access it
    await sql`ALTER TABLE "daily_os_migrations" ENABLE ROW LEVEL SECURITY;`;

    const appliedRows = await sql<{ name: string }[]>`
      SELECT "name" FROM "daily_os_migrations";
    `;
    const applied = new Set(appliedRows.map((r) => r.name));

    const coreTableRows = await sql<{ exists: string | null }[]>`
      SELECT to_regclass('public.daily_logs') AS exists;
    `;
    const hasCoreTable = Boolean(coreTableRows[0]?.exists);

    const rlsRoleRows = await sql<{ exists: number }[]>`
      SELECT 1 AS exists FROM pg_roles WHERE rolname = 'authenticated';
    `;
    const hasSupabaseAuthRole = rlsRoleRows.length > 0;

    const drizzleDir = path.join(repoRoot, 'drizzle');
    const sqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => /^\d+_.*\.sql$/.test(f))
      .sort();

    let appliedCount = 0;
    for (const file of sqlFiles) {
      if (applied.has(file)) {
        continue;
      }

      if (file.includes('supabase_rls') && !hasSupabaseAuthRole) {
        console.log(`[db:migrate] Skipping Supabase-only RLS migration ${file} (role 'authenticated' not present).`);
        continue;
      }

      // Bootstrap ledger for databases initialized before migration tracking existed
      if (file.startsWith('0000_') && hasCoreTable) {
        console.log(`[db:migrate] Recording already-present base schema ${file}...`);
        await sql`INSERT INTO "daily_os_migrations" ("name") VALUES (${file}) ON CONFLICT DO NOTHING;`;
        applied.add(file);
        continue;
      }

      console.log(`[db:migrate] Applying ${file}...`);
      const content = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
      const statements = content
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean);

      await sql.begin(async (tx) => {
        for (const stmt of statements) {
          await tx.unsafe(stmt);
        }
        await tx`INSERT INTO "daily_os_migrations" ("name") VALUES (${file}) ON CONFLICT DO NOTHING;`;
      });
      applied.add(file);
      appliedCount++;
    }
    console.log(
      appliedCount > 0
        ? `[db:migrate] Applied ${appliedCount} migration(s).`
        : '[db:migrate] Database schema is already up to date.',
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

runMigrations().catch((err) => {
  console.error('[db:migrate] Failed:', err);
  process.exit(1);
});
