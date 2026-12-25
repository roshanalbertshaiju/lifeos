/**
 * Domain utilities shared across API and Web.
 * Pure functions — safe in browser, Node, and serverless environments.
 */

export function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes the logical calendar date respecting `dayResetHour` (default 4 AM).
 * Example: at 01:30 AM on Dec 26 with dayResetHour=4, logical date is still 2026-12-25.
 */
export function getLogicalDate(now: Date = new Date(), dayResetHour = 4): string {
  const shifted = new Date(now.getTime());
  if (shifted.getHours() < dayResetHour) {
    shifted.setDate(shifted.getDate() - 1);
  }
  return formatLocalIsoDate(shifted);
}

/** Pure YYYY-MM-DD calendar day addition (no UTC DST drift). */
export function addDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Returns integer days from `fromDate` to `toDate` (e.g., 2026-12-25 -> 2026-12-29 = 4). */
export function diffDays(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const fromUtc = Date.UTC(fy!, fm! - 1, fd!);
  const toUtc = Date.UTC(ty!, tm! - 1, td!);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/** Returns ISO day of week 1 (Mon) .. 7 (Sun) for a YYYY-MM-DD string. */
export function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const day = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Returns ISO week key like `2026-W52` for a YYYY-MM-DD date string. */
export function getIsoWeekKey(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Returns month key like `2026-12` for a YYYY-MM-DD date string. */
export function getMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/**
 * Computes next scheduled date for a completed recurring task.
 * Supported rules:
 *   - `daily`
 *   - `weekdays` (Mon-Fri)
 *   - `weekly`
 *   - `weekly:1,3,5` (specific ISO weekdays 1=Mon..7=Sun)
 *   - `every:Nd` (N days after completion date, e.g., `every:7d`)
 *   - `monthly`
 */
export function computeNextRecurrenceDate(
  rule: string | null | undefined,
  baseDate: string,
  completedDate: string = baseDate,
): string | null {
  if (!rule) return null;
  const normalized = rule.trim().toLowerCase();
  if (!normalized) return null;

  if (normalized === 'daily') {
    return addDays(baseDate, 1);
  }

  if (normalized === 'weekdays') {
    let next = addDays(baseDate, 1);
    while (getIsoWeekday(next) >= 6) {
      next = addDays(next, 1);
    }
    return next;
  }

  if (normalized === 'weekly') {
    return addDays(baseDate, 7);
  }

  if (normalized.startsWith('weekly:')) {
    const days = normalized
      .slice('weekly:'.length)
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => n >= 1 && n <= 7);
    if (days.length === 0) return addDays(baseDate, 7);
    for (let i = 1; i <= 7; i++) {
      const candidate = addDays(baseDate, i);
      if (days.includes(getIsoWeekday(candidate))) return candidate;
    }
    return addDays(baseDate, 7);
  }

  const everyMatch = /^every:(\d+)d$/.exec(normalized);
  if (everyMatch) {
    const n = Math.max(1, Number.parseInt(everyMatch[1]!, 10));
    return addDays(completedDate, n);
  }

  if (normalized === 'monthly') {
    const [y, m, d] = baseDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y!, m!, d!)); // m is 1-based so this advances 1 month
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  return null;
}

/** Calculates sleep duration in whole minutes from ISO timestamps. */
export function calculateSleepMinutes(
  sleepStartIso: string | null | undefined,
  sleepEndIso: string | null | undefined,
): number | null {
  if (!sleepStartIso || !sleepEndIso) return null;
  const start = Date.parse(sleepStartIso);
  const end = Date.parse(sleepEndIso);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  return Math.round((end - start) / 60_000);
}

export function formatMinutesAsHm(totalMinutes: number | null | undefined): string {
  if (totalMinutes == null || totalMinutes < 0) return '—';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Epley estimated 1RM formula: weight * (1 + reps / 30). */
export function calculateEpley1RM(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export interface ParsedQuickTask {
  title: string;
  listName: string;
  scheduledDate: string | null;
  isTop3: boolean;
}

/**
 * Fast natural-language parser for Cmd+K and inline quick task capture.
 * Supports:
 *   #work / #studies / #personal -> listName
 *   @today / @tomorrow / @YYYY-MM-DD -> scheduledDate
 *   !top3 -> isTop3 = true
 */
export function parseQuickTaskInput(raw: string, todayDate: string): ParsedQuickTask {
  let listName = 'Inbox';
  let scheduledDate: string | null = null;
  let isTop3 = false;

  const tokens = raw.trim().split(/\s+/);
  const remaining: string[] = [];

  for (const token of tokens) {
    if (/^#[a-zA-Z0-9_-]+$/.test(token)) {
      const name = token.slice(1);
      listName = name.charAt(0).toUpperCase() + name.slice(1);
      continue;
    }
    if (token.toLowerCase() === '@today') {
      scheduledDate = todayDate;
      continue;
    }
    if (token.toLowerCase() === '@tomorrow' || token.toLowerCase() === '@tmrw') {
      scheduledDate = addDays(todayDate, 1);
      continue;
    }
    if (/^@\d{4}-\d{2}-\d{2}$/.test(token)) {
      scheduledDate = token.slice(1);
      continue;
    }
    if (token.toLowerCase() === '!top3' || token.toLowerCase() === '!top') {
      isTop3 = true;
      if (!scheduledDate) scheduledDate = todayDate;
      continue;
    }
    remaining.push(token);
  }

  return {
    title: remaining.join(' ').trim() || raw.trim(),
    listName,
    scheduledDate,
    isTop3,
  };
}
