import { Hono } from 'hono';
import { z } from 'zod';
import {
  coachChatRequestSchema,
  coachLiveTokenRequestSchema,
  coachToolExecuteRequestSchema,
  isoDateSchema,
} from '@daily-os/shared';
import { parseJsonBody } from '../lib/http.js';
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
import { getCoachDailyUsage } from '../services/aiUsage.js';

export const coachRoutes = new Hono<{ Variables: AuthVariables }>();

const briefRefreshSchema = z.object({
  date: isoDateSchema.optional(),
});

coachRoutes.get('/coach/status', async (c) => {
  const status = getCoachStatus();
  const warm = c.req.query('warm');
  const date = c.req.query('date');
  if (date !== undefined && !isoDateSchema.safeParse(date).success) {
    return c.json({ error: 'Invalid date' }, 400);
  }
  const userId = c.get('userId');
  if (status.configured && warm === '1' && userId) {
    warmDailyOsCoachContext(userId, date);
  }
  const usage = userId
    ? await getCoachDailyUsage(userId, date).catch(() => undefined)
    : undefined;
  return c.json({ ...status, usage });
});

coachRoutes.post('/coach/chat', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, coachChatRequestSchema, {
    invalidMessage: 'Invalid coach chat request',
  });
  if (!parsed.ok) return parsed.response;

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
  if (rawDate !== undefined && !isoDateSchema.safeParse(rawDate).success) {
    return c.json({ error: 'Invalid date' }, 400);
  }
  const forceRefresh = c.req.query('refresh') === '1';

  const brief = await generateDailyMorningBrief({ userId, date: rawDate, forceRefresh });
  return c.json({ brief });
});

coachRoutes.post('/coach/brief/refresh', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, briefRefreshSchema, {
    allowEmpty: true,
    invalidMessage: 'Invalid brief refresh payload',
  });
  if (!parsed.ok) return parsed.response;

  const brief = await generateDailyMorningBrief({
    userId,
    date: parsed.data.date,
    forceRefresh: true,
  });
  return c.json({ brief });
});

coachRoutes.post('/coach/live/token', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, coachLiveTokenRequestSchema, {
    allowEmpty: true,
    invalidMessage: 'Invalid live session request',
  });
  if (!parsed.ok) return parsed.response;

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
  const parsed = await parseJsonBody(c, coachToolExecuteRequestSchema, {
    invalidMessage: 'Invalid coach tool request',
  });
  if (!parsed.ok) return parsed.response;

  const result = await executeCoachTaskTool({
    userId,
    name: parsed.data.name,
    args: parsed.data.args,
    date: parsed.data.date,
  });

  return c.json(result);
});
