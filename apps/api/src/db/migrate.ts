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
  const sql = postgres(databaseUrl, { max: 1, prepare: false, ssl: isLocal ? false : 'require' });
  try {
    const drizzleDir = path.join(repoRoot, 'drizzle');
    const sqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => /^\d+_.*\.sql$/.test(f))
      .sort();

    for (const file of sqlFiles) {
      console.log(`[db:migrate] Applying ${file}...`);
      const content = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
      const statements = content
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean);

      for (const stmt of statements) {
        await sql.unsafe(stmt);
      }
    }
    console.log('[db:migrate] All migrations applied.');
  } finally {
    await sql.end();
  }
}

runMigrations().catch((err) => {
  console.error('[db:migrate] Failed:', err);
  process.exit(1);
});
