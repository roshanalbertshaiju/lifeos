import { Hono } from 'hono';
import {
  coachChatRequestSchema,
  coachLiveTokenRequestSchema,
  coachToolExecuteRequestSchema,
} from '@daily-os/shared';
import type { AuthVariables } from '../middleware/auth.js';
import {
  CoachServiceError,
  createCoachLiveSessionToken,
  generateDailyMorningBrief,
  getCoachStatus,
  runCoachChat,
} from '../services/geminiCoach.js';
import { warmDailyOsCoachContext } from '../services/coachContext.js';
import { executeCoachTaskTool } from '../services/coachTools.js';

export const coachRoutes = new Hono<{ Variables: AuthVariables }>();

coachRoutes.get('/coach/status', (c) => {
  const status = getCoachStatus();
  const warm = c.req.query('warm');
  const date = c.req.query('date');
  if (status.configured && warm === '1') {
    const userId = c.get('userId');
    if (userId) {
      warmDailyOsCoachContext(userId, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined);
    }
  }
  return c.json(status);
});

coachRoutes.post('/coach/chat', async (c) => {
  const userId = c.get('userId');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const parsed = coachChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid coach chat request', issues: parsed.error.issues }, 400);
  }

  try {
    const result = await runCoachChat({
      userId,
      message: parsed.data.message,
      date: parsed.data.date,
      history: parsed.data.history,
      previousInteractionId: parsed.data.previousInteractionId ?? null,
    });
    return c.json(result);
  } catch (err) {
    if (err instanceof CoachServiceError) {
      return c.json({ error: err.message }, err.status as 400 | 429 | 500 | 502 | 503);
    }
    throw err;
  }
});

coachRoutes.get('/coach/brief', async (c) => {
  const userId = c.get('userId');
  const rawDate = c.req.query('date');
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
  const forceRefresh = c.req.query('refresh') === '1';

  const brief = await generateDailyMorningBrief({ userId, date, forceRefresh });
  return c.json({ brief });
});

coachRoutes.post('/coach/brief/refresh', async (c) => {
  const userId = c.get('userId');
  let rawDate: string | undefined;
  try {
    const body = (await c.req.json()) as { date?: string };
    if (body?.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      rawDate = body.date;
    }
  } catch {
    // Optional body
  }

  const brief = await generateDailyMorningBrief({
    userId,
    date: rawDate,
    forceRefresh: true,
  });
  return c.json({ brief });
});

coachRoutes.post('/coach/live/token', async (c) => {
  const userId = c.get('userId');
  let body: unknown = {};
  const rawText = await c.req.text();
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }
  }

  const parsed = coachLiveTokenRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid live session request', issues: parsed.error.issues }, 400);
  }

  try {
    const result = await createCoachLiveSessionToken({
      userId,
      date: parsed.data.date,
      voice: parsed.data.voice,
      ritualMode: parsed.data.ritualMode,
      history: parsed.data.history,
    });
    return c.json(result);
  } catch (err) {
    if (err instanceof CoachServiceError) {
      return c.json({ error: err.message }, err.status as 400 | 429 | 500 | 502 | 503);
    }
    throw err;
  }
});

coachRoutes.post('/coach/tools/execute', async (c) => {
  const userId = c.get('userId');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const parsed = coachToolExecuteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid coach tool request', issues: parsed.error.issues }, 400);
  }

  const result = await executeCoachTaskTool({
    userId,
    name: parsed.data.name,
    args: parsed.data.args,
    date: parsed.data.date,
  });

  return c.json(result);
});
