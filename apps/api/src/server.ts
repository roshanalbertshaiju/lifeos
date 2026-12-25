import 'dotenv/config';
import { serve } from '@hono/node-server';
import { app } from './app.js';
import { ensureDbReady, getDriverMode } from './db/client.js';

const port = Number(process.env.PORT ?? 3001);

async function main() {
  await ensureDbReady();
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(
      `[daily-os/api] Listening on http://localhost:${info.port}/api (driver: ${getDriverMode()})`,
    );
  });
}

main().catch((err) => {
  console.error('[daily-os/api] Failed to start:', err);
  process.exit(1);
});
