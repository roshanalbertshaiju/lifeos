import { and, eq, sql } from 'drizzle-orm';
import { aiUsageDaily, getLogicalDate } from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { getOrCreateSettings } from '../routes/settings.js';

export const DEFAULT_GEMINI_DAILY_REQUEST_LIMIT = 50;
export const DEFAULT_GEMINI_DAILY_TOKEN_LIMIT = 250_000;
const RATE_LIMIT_ACTIVE_WINDOW_MS = 15 * 60 * 1000;

export type CoachUsageStatus = 'ok' | 'warning' | 'critical' | 'exhausted';

export interface CoachUsageDto {
  date: string;
  requestsUsed: number;
  requestLimit: number;
  totalTokens: number;
  tokenLimit: number;
  usedPercent: number;
  remainingPercent: number;
  status: CoachUsageStatus;
  rateLimited: boolean;
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getGeminiDailyRequestLimit(): number {
  return parsePositiveIntEnv('GEMINI_DAILY_REQUEST_LIMIT', DEFAULT_GEMINI_DAILY_REQUEST_LIMIT);
}

export function getGeminiDailyTokenLimit(): number {
  return parsePositiveIntEnv('GEMINI_DAILY_TOKEN_LIMIT', DEFAULT_GEMINI_DAILY_TOKEN_LIMIT);
}

async function resolveUsageDate(userId: string, date?: string): Promise<string> {
  if (date) return date;
  const settings = await getOrCreateSettings(userId);
  return getLogicalDate(new Date(), settings.dayResetHour);
}

export function computeCoachUsageDto(params: {
  date: string;
  requestsUsed: number;
  totalTokens: number;
  lastRateLimitedAt?: Date | null;
  nowMs?: number;
}): CoachUsageDto {
  const requestLimit = getGeminiDailyRequestLimit();
  const tokenLimit = getGeminiDailyTokenLimit();
  const nowMs = params.nowMs ?? Date.now();

  const requestsUsed = Math.max(0, params.requestsUsed);
  const totalTokens = Math.max(0, params.totalTokens);
  const rateLimited = Boolean(
    params.lastRateLimitedAt &&
      nowMs - params.lastRateLimitedAt.getTime() < RATE_LIMIT_ACTIVE_WINDOW_MS,
  );

  const reqPct = requestLimit > 0 ? (requestsUsed / requestLimit) * 100 : 0;
  const tokPct = tokenLimit > 0 ? (totalTokens / tokenLimit) * 100 : 0;
  const rawPct = Math.max(reqPct, tokPct);
  const usedPercent = rateLimited ? 100 : Math.min(100, Math.round(rawPct));
  const remainingPercent = Math.max(0, 100 - usedPercent);

  let status: CoachUsageStatus = 'ok';
  if (rateLimited || usedPercent >= 100) {
    status = 'exhausted';
  } else if (usedPercent >= 85) {
    status = 'critical';
  } else if (usedPercent >= 65) {
    status = 'warning';
  }

  return {
    date: params.date,
    requestsUsed,
    requestLimit,
    totalTokens,
    tokenLimit,
    usedPercent,
    remainingPercent,
    status,
    rateLimited,
  };
}

export async function getCoachDailyUsage(userId: string, date?: string): Promise<CoachUsageDto> {
  const resolvedDate = await resolveUsageDate(userId, date);
  const db = getDb();
  const [row] = await db
    .select({
      requestsUsed: aiUsageDaily.requestsUsed,
      totalTokens: aiUsageDaily.totalTokens,
      lastRateLimitedAt: aiUsageDaily.lastRateLimitedAt,
    })
    .from(aiUsageDaily)
    .where(and(eq(aiUsageDaily.userId, userId), eq(aiUsageDaily.date, resolvedDate)));

  return computeCoachUsageDto({
    date: resolvedDate,
    requestsUsed: row?.requestsUsed ?? 0,
    totalTokens: row?.totalTokens ?? 0,
    lastRateLimitedAt: row?.lastRateLimitedAt ?? null,
  });
}

export async function recordGeminiUsage(params: {
  userId: string;
  date?: string;
  requests?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}): Promise<CoachUsageDto> {
  const resolvedDate = await resolveUsageDate(params.userId, params.date);
  const requests = Math.max(0, Math.round(params.requests ?? 1));
  const inputTokens = Math.max(0, Math.round(params.inputTokens ?? 0));
  const outputTokens = Math.max(0, Math.round(params.outputTokens ?? 0));
  const totalTokens = Math.max(
    inputTokens + outputTokens,
    Math.round(params.totalTokens ?? 0),
  );
  const now = new Date();
  const db = getDb();

  const [row] = await db
    .insert(aiUsageDaily)
    .values({
      userId: params.userId,
      date: resolvedDate,
      requestsUsed: requests,
      inputTokens,
      outputTokens,
      totalTokens,
      lastRateLimitedAt: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [aiUsageDaily.userId, aiUsageDaily.date],
      set: {
        requestsUsed: sql`${aiUsageDaily.requestsUsed} + ${requests}`,
        inputTokens: sql`${aiUsageDaily.inputTokens} + ${inputTokens}`,
        outputTokens: sql`${aiUsageDaily.outputTokens} + ${outputTokens}`,
        totalTokens: sql`${aiUsageDaily.totalTokens} + ${totalTokens}`,
        lastRateLimitedAt: null,
        updatedAt: now,
      },
    })
    .returning();

  return computeCoachUsageDto({
    date: resolvedDate,
    requestsUsed: row?.requestsUsed ?? requests,
    totalTokens: row?.totalTokens ?? totalTokens,
    lastRateLimitedAt: row?.lastRateLimitedAt ?? null,
  });
}

export async function recordGeminiRateLimit(
  userId: string,
  date?: string,
): Promise<CoachUsageDto> {
  const resolvedDate = await resolveUsageDate(userId, date);
  const now = new Date();
  const db = getDb();

  const [row] = await db
    .insert(aiUsageDaily)
    .values({
      userId,
      date: resolvedDate,
      requestsUsed: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      lastRateLimitedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [aiUsageDaily.userId, aiUsageDaily.date],
      set: {
        lastRateLimitedAt: now,
        updatedAt: now,
      },
    })
    .returning();

  return computeCoachUsageDto({
    date: resolvedDate,
    requestsUsed: row?.requestsUsed ?? 0,
    totalTokens: row?.totalTokens ?? 0,
    lastRateLimitedAt: row?.lastRateLimitedAt ?? now,
  });
}
