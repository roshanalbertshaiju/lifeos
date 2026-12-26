import type { Context } from 'hono';
import type { z } from 'zod';
import { uuidSchema } from '@daily-os/shared';

type ParsedJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: Response };

/**
 * Safely reads and validates a JSON request body.
 * Returns 400 on malformed JSON instead of letting SyntaxError bubble to 500.
 */
export async function parseJsonBody<TSchema extends z.ZodTypeAny>(
  c: Context,
  schema: TSchema,
  options?: { allowEmpty?: boolean; invalidMessage?: string },
): Promise<ParsedJsonResult<z.infer<TSchema>>> {
  let raw: unknown;
  try {
    if (options?.allowEmpty) {
      const text = await c.req.text();
      if (!text.trim()) {
        raw = {};
      } else {
        raw = JSON.parse(text);
      }
    } else {
      raw = await c.req.json();
    }
  } catch {
    return {
      ok: false,
      response: c.json({ error: 'Invalid JSON body' }, 400),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json(
        {
          error: options?.invalidMessage ?? 'Validation failed',
          issues: parsed.error.issues,
        },
        400,
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

/**
 * Validates a UUID route parameter, returning 400 instead of letting Postgres throw 22P02/500.
 */
export function parseUuidParam(
  c: Context,
  paramName: string,
): { ok: true; id: string } | { ok: false; response: Response } {
  const value = c.req.param(paramName);
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json({ error: `Invalid ${paramName}` }, 400),
    };
  }
  return { ok: true, id: parsed.data };
}

/**
 * Checks whether a Drizzle / postgres-js / PGlite error matches a Postgres SQLSTATE code.
 */
export function isPgErrorCode(err: unknown, code: string): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return e.code === code || e.cause?.code === code;
}
