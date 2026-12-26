import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ensureDbReady } from './db/client.js';
import { authMiddleware, type AuthVariables } from './middleware/auth.js';
import { healthRoutes } from './routes/health.js';
import { settingsRoutes } from './routes/settings.js';
import { todayRoutes } from './routes/today.js';
import { habitRoutes } from './routes/habits.js';
import { taskRoutes } from './routes/tasks.js';
import { projectRoutes } from './routes/projects.js';
import { targetRoutes } from './routes/targets.js';
import { shutdownRoutes } from './routes/shutdown.js';
import { libraryRoutes } from './routes/library.js';
import { vaultRoutes } from './routes/vault.js';
import { focusRoutes } from './routes/focus.js';
import { workoutRoutes } from './routes/workouts.js';
import { insightsRoutes } from './routes/insights.js';
import { calendarRoutes } from './routes/calendar.js';
import { exportRoutes } from './routes/export.js';
import { coachRoutes } from './routes/coach.js';
import { weeklyRoutes } from './routes/weekly.js';
import { invalidateCoachContextCache } from './services/coachContext.js';

export const app = new Hono<{ Variables: AuthVariables }>().basePath('/api');

function resolveCorsOrigin(origin: string): string | undefined {
  if (!origin) return '*';
  if (process.env.NODE_ENV !== 'production') {
    return origin;
  }

  const configured = new Set<string>([
    'https://lifeos-six-gules-58.vercel.app',
    ...(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  ]);
  if (process.env.VERCEL_URL) {
    configured.add(`https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    configured.add(
      `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, '')}`,
    );
  }

  const normalized = origin.replace(/\/+$/, '');
  return configured.has(normalized) ? origin : undefined;
}

app.use(
  '*',
  cors({
    origin: (origin) => resolveCorsOrigin(origin),
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
);

app.route('/', healthRoutes);

// Ensure local PGlite migrations are ready before handling data routes
app.use('*', async (_c, next) => {
  await ensureDbReady();
  return next();
});

// All authenticated Daily OS endpoints
app.use('*', authMiddleware);

// Keep Coach context cache fresh whenever the user mutates any Daily OS record
app.use('*', async (c, next) => {
  await next();
  const method = c.req.method.toUpperCase();
  if (
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') &&
    c.res.status < 400 &&
    !c.req.path.endsWith('/coach/live/token') &&
    !c.req.path.endsWith('/coach/chat')
  ) {
    const userId = c.get('userId');
    if (userId) invalidateCoachContextCache(userId);
  }
});

app.route('/', settingsRoutes);
app.route('/', todayRoutes);
app.route('/', habitRoutes);
app.route('/', taskRoutes);
app.route('/', projectRoutes);
app.route('/', targetRoutes);
app.route('/', shutdownRoutes);
app.route('/', libraryRoutes);
app.route('/', vaultRoutes);
app.route('/', focusRoutes);
app.route('/', workoutRoutes);
app.route('/', insightsRoutes);
app.route('/', calendarRoutes);
app.route('/', exportRoutes);
app.route('/', coachRoutes);
app.route('/', weeklyRoutes);

app.onError((err, c) => {
  console.error('[api] Unhandled error:', err);
  return c.json({ error: 'Internal server error' }, 500);
});
