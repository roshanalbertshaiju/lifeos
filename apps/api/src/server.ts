import './env.js';
import { serve } from '@hono/node-server';
import { app } from './app.js';
import { closeDb, ensureDbReady, getDriverMode } from './db/client.js';

const rawPort = Number.parseInt(process.env.PORT ?? '3001', 10);
const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3001;

async function main() {
  await ensureDbReady();
  const server = serve({ fetch: app.fetch, port }, (info) => {
    console.log(
      `[daily-os/api] Listening on http://localhost:${info.port}/api (driver: ${getDriverMode()})`,
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[daily-os/api] Received ${signal}, closing connections...`);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    try {
      await closeDb();
    } catch (err) {
      console.error('[daily-os/api] Error closing DB:', err);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[daily-os/api] Failed to start:', err);
  process.exit(1);
});
