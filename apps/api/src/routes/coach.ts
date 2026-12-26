import { Hono } from 'hono';
import { coachChatRequestSchema, coachLiveTokenRequestSchema } from '@daily-os/shared';
import type { AuthVariables } from '../middleware/auth.js';
import {
  CoachServiceError,
  createCoachLiveSessionToken,
  getCoachStatus,
  runCoachChat,
} from '../services/geminiCoach.js';

export const coachRoutes = new Hono<{ Variables: AuthVariables }>();

coachRoutes.get('/coach/status', (c) => {
  return c.json(getCoachStatus());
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
