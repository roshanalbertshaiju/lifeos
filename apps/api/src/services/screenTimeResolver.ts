import { and, eq, gte, lte } from 'drizzle-orm';
import { dailyLogs } from '@daily-os/shared';
import type { AppDb } from '../db/client.js';

export interface ResolvedScreenTime {
  date: string;
  totalMins: number | null;
  source: 'manual' | 'telemetry';
}

/**
 * Phase 2 Telemetry Readiness Abstraction.
 * Currently reads `daily_logs.phone_mins_manual`.
 * When `device_telemetry(date, device, app_name, category, minutes, source)` is added in Phase 2,
 * update ONLY this resolver to COALESCE telemetry sums over manual entries when
 * `user_settings.prefer_telemetry_over_manual` is enabled.
 */
export async function resolveDailyScreenTime(
  db: AppDb,
  userId: string,
  fromDate: string,
  toDate: string,
): Promise<ResolvedScreenTime[]> {
  const rows = await db
    .select({
      date: dailyLogs.date,
      phoneMinsManual: dailyLogs.phoneMinsManual,
    })
    .from(dailyLogs)
    .where(
      and(
        eq(dailyLogs.userId, userId),
        gte(dailyLogs.date, fromDate),
        lte(dailyLogs.date, toDate),
      ),
    );

  return rows.map((row) => ({
    date: row.date,
    totalMins: row.phoneMinsManual,
    source: 'manual',
  }));
}
