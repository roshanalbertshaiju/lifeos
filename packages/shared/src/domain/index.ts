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
    const targetYear = m! === 12 ? y! + 1 : y!;
    const targetMonth = m! === 12 ? 1 : m! + 1;
    const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    const clampedDay = Math.min(d!, daysInTargetMonth);
    const yy = String(targetYear).padStart(4, '0');
    const mm = String(targetMonth).padStart(2, '0');
    const dd = String(clampedDay).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  return null;
}

/**
 * Returns a half-open `[start, end)` UTC timestamp window for a logical calendar day
 * respecting `dayResetHour` (default 4 AM). Adjacent days never overlap or double-count.
 */
export function getLogicalDayUtcBounds(
  isoDate: string,
  dayResetHour = 4,
): { start: Date; end: Date } {
  const hour = Math.max(0, Math.min(23, Math.floor(dayResetHour)));
  const hh = String(hour).padStart(2, '0');
  const nextDate = addDays(isoDate, 1);
  return {
    start: new Date(`${isoDate}T${hh}:00:00.000Z`),
    end: new Date(`${nextDate}T${hh}:00:00.000Z`),
  };
}

/**
 * Maps a UTC timestamp back to its logical `YYYY-MM-DD` date respecting `dayResetHour`.
 * Mirrors `getLogicalDayUtcBounds` so bucketing and range queries always agree.
 */
export function getLogicalDateFromUtcTimestamp(ts: Date, dayResetHour = 4): string {
  const hour = Math.max(0, Math.min(23, Math.floor(dayResetHour)));
  const shifted = new Date(ts.getTime() - hour * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

/**
 * Encodes a local Date's wall-clock components (YYYY-MM-DD HH:mm) as UTC ISO
 * so server-side analytics (`getUTCHours`) and all clients render identical wall-clock times.
 */
export function toWallClockUtcIso(localDate: Date): string {
  const y = localDate.getFullYear();
  const m = String(localDate.getMonth() + 1).padStart(2, '0');
  const d = String(localDate.getDate()).padStart(2, '0');
  const hh = String(localDate.getHours()).padStart(2, '0');
  const mm = String(localDate.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:00.000Z`;
}

/** Parses a wall-clock UTC ISO timestamp back into a local Date with identical clock fields. */
export function parseWallClockUtcToLocal(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    0,
    0,
  );
}

/**
 * Computes the wake-up `daily_logs.date` (YYYY-MM-DD) for a bedtime.
 * Evening bedtimes (12:00..23:59) belong to tomorrow's log; after-midnight bedtimes (00:00..11:59) belong to that calendar day.
 */
export function getSleepTargetDate(bedtimeLocal: Date): string {
  const calDate = formatLocalIsoDate(bedtimeLocal);
  return bedtimeLocal.getHours() >= 12 ? addDays(calDate, 1) : calDate;
}

/** Resolves a user-picked bedtime (HH:mm) to the closest local Date within ±12 hours of `now`. */
export function resolveBedtimeLocal(now: Date, hour: number, minute: number): Date {
  const candidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hour,
    minute,
    0,
    0,
  );
  const diffMs = candidate.getTime() - now.getTime();
  const twelveHoursMs = 12 * 60 * 60_000;
  if (diffMs < -twelveHoursMs) {
    candidate.setDate(candidate.getDate() + 1);
  } else if (diffMs > twelveHoursMs) {
    candidate.setDate(candidate.getDate() - 1);
  }
  return candidate;
}

/** Resolves a user-picked wake time (HH:mm) so it falls strictly after `bedtimeLocal`. */
export function resolveWakeTimeLocal(
  bedtimeLocal: Date,
  hour: number,
  minute: number,
  anchorLocal: Date = new Date(),
): Date {
  const candidate = new Date(
    anchorLocal.getFullYear(),
    anchorLocal.getMonth(),
    anchorLocal.getDate(),
    hour,
    minute,
    0,
    0,
  );
  while (candidate.getTime() <= bedtimeLocal.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  while (candidate.getTime() - bedtimeLocal.getTime() >= 24 * 60 * 60_000) {
    candidate.setDate(candidate.getDate() - 1);
  }
  return candidate;
}

/** Determines whether an active sleep session is ready to auto-prompt the morning wake-up check-in. */
export function shouldPromptMorningCheckin(
  bedtimeLocal: Date,
  targetDate: string,
  now: Date = new Date(),
  dayResetHour = 4,
  minSleepMins = 180,
): boolean {
  const elapsedMins = Math.floor((now.getTime() - bedtimeLocal.getTime()) / 60_000);
  if (elapsedMins < 30) return false;
  if (elapsedMins >= minSleepMins) return true;
  const logicalToday = getLogicalDate(now, dayResetHour);
  return logicalToday >= targetDate && now.getHours() >= dayResetHour;
}

/**
 * Returns true during the evening/late-night bedtime window (default 20:00 until dayResetHour),
 * so the "Going to Sleep" CTA stays out of the way during daytime hours.
 */
export function isBedtimeWindow(
  now: Date = new Date(),
  dayResetHour = 4,
  bedtimeStartHour = 20,
): boolean {
  const h = now.getHours();
  return h >= bedtimeStartHour || h < dayResetHour;
}

export function formatMinutesAsHm(totalMinutes: number | null | undefined): string {
  if (totalMinutes == null || totalMinutes < 0) return '—';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Formats milliliters concisely (e.g., 0 -> "0 ml", 750 -> "750 ml", 1250 -> "1.25L", 2500 -> "2.5L"). */
export function formatWaterVolume(ml: number | null | undefined): string {
  if (ml == null || ml < 0) return '0 ml';
  if (ml < 1000) return `${Math.round(ml)} ml`;
  const liters = Math.round((ml / 1000) * 100) / 100;
  return `${liters}L`;
}

/** Epley estimated 1RM formula: weight * (1 + reps / 30). */
export function calculateEpley1RM(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export type ExerciseKind = 'weighted' | 'weighted_bw' | 'bodyweight' | 'timed';
export type SetTagKind = 'warmup' | 'working' | 'failure';

export interface SetPerformance {
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  tag: SetTagKind;
  bodyweightKg?: number | null;
}

/**
 * Computes effective external+bodyweight load for PR & 1RM calculations.
 * Supports negative `weightKg` on `weighted_bw` for assisted pull-ups/dips.
 */
export function computeEffectiveLoadKg(
  exerciseType: ExerciseKind,
  weightKg: number | null | undefined,
  bodyweightKg: number | null | undefined,
): number {
  const w = weightKg ?? 0;
  const bw = bodyweightKg ?? 0;
  if (exerciseType === 'weighted') return Math.max(0, w);
  if (exerciseType === 'weighted_bw') return Math.max(0, bw + w);
  if (exerciseType === 'bodyweight') return Math.max(0, bw);
  return 0;
}

export type PrType = 'weight' | '1rm' | 'reps' | 'volume' | 'duration';

/**
 * Evaluates whether a completed set achieves any personal records compared to prior history.
 * Warmup sets are strictly excluded from PR evaluation.
 */
export function evaluateSetPRs(
  candidate: SetPerformance,
  history: SetPerformance[],
  exerciseType: ExerciseKind,
): PrType[] {
  if (candidate.tag === 'warmup') return [];

  const validHistory = history.filter((h) => h.tag !== 'warmup');
  if (validHistory.length === 0) {
    // First ever working set for this exercise isn't flagged as a broken PR unless there is prior baseline
    return [];
  }

  const prs: PrType[] = [];

  if (exerciseType === 'timed') {
    const curDur = candidate.durationSec ?? 0;
    const maxDur = validHistory.reduce((m, h) => Math.max(m, h.durationSec ?? 0), 0);
    if (curDur > maxDur && curDur > 0) prs.push('duration');
    return prs;
  }

  const curReps = candidate.reps ?? 0;
  if (curReps <= 0) return [];

  if (exerciseType === 'bodyweight') {
    const maxReps = validHistory.reduce((m, h) => Math.max(m, h.reps ?? 0), 0);
    if (curReps > maxReps) prs.push('reps');
    return prs;
  }

  const curLoad = computeEffectiveLoadKg(exerciseType, candidate.weightKg, candidate.bodyweightKg);
  const cur1RM = calculateEpley1RM(curLoad, curReps);
  const curVol = curLoad * curReps;

  let maxLoad = 0;
  let max1RM = 0;
  let maxVol = 0;
  let maxRepsAtOrAboveLoad = 0;
  let hasComparableLoad = false;

  for (const h of validHistory) {
    const hReps = h.reps ?? 0;
    if (hReps <= 0) continue;
    const hLoad = computeEffectiveLoadKg(exerciseType, h.weightKg, h.bodyweightKg);
    maxLoad = Math.max(maxLoad, hLoad);
    max1RM = Math.max(max1RM, calculateEpley1RM(hLoad, hReps));
    maxVol = Math.max(maxVol, hLoad * hReps);
    if (hLoad >= curLoad - 0.01) {
      hasComparableLoad = true;
      maxRepsAtOrAboveLoad = Math.max(maxRepsAtOrAboveLoad, hReps);
    }
  }

  if (curLoad > maxLoad && curLoad > 0) prs.push('weight');
  if (cur1RM > max1RM && cur1RM > 0) prs.push('1rm');
  if (hasComparableLoad && curReps > maxRepsAtOrAboveLoad) prs.push('reps');
  if (curVol > maxVol && curVol > 0) prs.push('volume');

  return prs;
}

/**
 * Extracts only working/failure sets from a previous session in set order
 * so extra warmups never shift ghost alignment off by one.
 */
export function extractWorkingGhostSets<T extends { tag: SetTagKind; setNo: number }>(
  previousSets: T[],
): T[] {
  return previousSets
    .filter((s) => s.tag !== 'warmup')
    .sort((a, b) => a.setNo - b.setNo);
}

/** Computes a rolling moving average over nullable numeric daily points. */
export function computeRollingAverage(
  points: Array<{ date: string; value: number | null }>,
  windowSize = 7,
): Array<{ date: string; value: number | null; rollingAvg: number | null }> {
  return points.map((pt, idx) => {
    const start = Math.max(0, idx - windowSize + 1);
    const slice = points
      .slice(start, idx + 1)
      .map((p) => p.value)
      .filter((v): v is number => v !== null);
    const avg =
      slice.length > 0
        ? Math.round((slice.reduce((a, b) => a + b, 0) / slice.length) * 100) / 100
        : null;
    return { ...pt, rollingAvg: avg };
  });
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

export type DayTier = 'empty' | 'showed_up' | 'strong' | 'full_sweep';
export type DayPeriod = 'morning' | 'midday' | 'evening';

export interface DailyScoreInput {
  top3Done: number;
  top3Total: number;
  habitsDone: number;
  habitsTotal: number;
  sleepLogged: boolean;
  waterMl: number;
  waterTargetMl: number;
  shutdownDone: boolean;
  focusMins?: number;
  workoutCompleted?: boolean;
}

/**
 * Unified Daily Signal score (0..100):
 * 40% Top 3 · 35% Scheduled Habits · 15% Vitals (Sleep + Water) · 10% Shutdown.
 * Automatically redistributes Top 3 / Habits weight if either category has 0 items scheduled.
 */
export function computeDailyScore(input: DailyScoreInput): number {
  const hasTop3 = input.top3Total > 0;
  const hasHabits = input.habitsTotal > 0;
  const waterTarget = input.waterTargetMl > 0 ? input.waterTargetMl : 2500;
  const waterRatio = Math.max(0, Math.min(1, (input.waterMl || 0) / waterTarget));
  const sleepRatio = input.sleepLogged ? 1 : 0;
  const vitalsRatio = (sleepRatio + waterRatio) / 2;
  const top3Ratio = hasTop3 ? Math.max(0, Math.min(1, input.top3Done / input.top3Total)) : 0;
  const habitsRatio = hasHabits ? Math.max(0, Math.min(1, input.habitsDone / input.habitsTotal)) : 0;
  const shutdownRatio = input.shutdownDone ? 1 : 0;

  let wTop3 = 40;
  let wHabits = 35;
  let wVitals = 15;
  let wShutdown = 10;

  if (!hasTop3 && hasHabits) {
    wTop3 = 0;
    wHabits = 60;
    wVitals = 25;
    wShutdown = 15;
  } else if (hasTop3 && !hasHabits) {
    wTop3 = 60;
    wHabits = 0;
    wVitals = 25;
    wShutdown = 15;
  } else if (!hasTop3 && !hasHabits) {
    wTop3 = 0;
    wHabits = 0;
    wVitals = 70;
    wShutdown = 30;
  }

  const raw =
    top3Ratio * wTop3 +
    habitsRatio * wHabits +
    vitalsRatio * wVitals +
    shutdownRatio * wShutdown;

  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** Anti-guilt day tier: rewards a "Showed Up" floor while celebrating "Full Sweep" days. */
export function computeDayTier(input: DailyScoreInput, precomputedScore?: number): DayTier {
  const score = precomputedScore ?? computeDailyScore(input);
  if (score >= 95 && input.shutdownDone) return 'full_sweep';
  if (score >= 75) return 'strong';

  const showedUp =
    input.top3Done >= 1 ||
    (input.habitsTotal > 0 && input.habitsDone / input.habitsTotal >= 0.5) ||
    input.shutdownDone ||
    (input.focusMins ?? 0) >= 15 ||
    Boolean(input.workoutCompleted);

  return showedUp ? 'showed_up' : 'empty';
}

export interface MomentumStats {
  activeStreak: number;
  momentum14dPct: number;
  missedYesterday: boolean;
}

/**
 * Computes anti-guilt Active Streak & 14-Day Momentum % from day tiers.
 * Does not prematurely break streak or dip momentum in the morning before Today has activity.
 */
export function computeMomentumStats(
  days: ReadonlyArray<{ date: string; tier: DayTier }>,
  logicalToday: string,
): MomentumStats {
  const tierMap = new Map<string, DayTier>();
  for (const d of days) {
    tierMap.set(d.date, d.tier);
  }

  const isActive = (iso: string): boolean => {
    const t = tierMap.get(iso);
    return t != null && t !== 'empty';
  };

  const todayActive = isActive(logicalToday);
  const yesterday = addDays(logicalToday, -1);
  const yesterdayActive = isActive(yesterday);

  let activeStreak = 0;
  const startAnchor = todayActive ? logicalToday : yesterdayActive ? yesterday : null;
  if (startAnchor) {
    let cursor = startAnchor;
    for (let i = 0; i < 365; i++) {
      if (!isActive(cursor)) break;
      activeStreak++;
      cursor = addDays(cursor, -1);
    }
  }

  // Rolling 14-day window: include today once active, otherwise evaluate last 14 completed days
  const windowEnd = todayActive ? logicalToday : yesterday;
  let activeIn14 = 0;
  for (let i = 0; i < 14; i++) {
    if (isActive(addDays(windowEnd, -i))) {
      activeIn14++;
    }
  }
  const momentum14dPct = Math.round((activeIn14 / 14) * 100);

  // Only flag missedYesterday if user has prior history (avoids shaming brand-new Day 1 users)
  let hasPriorHistory = false;
  for (let i = 2; i <= 15; i++) {
    if (isActive(addDays(logicalToday, -i))) {
      hasPriorHistory = true;
      break;
    }
  }

  return {
    activeStreak,
    momentum14dPct,
    missedYesterday: !yesterdayActive && hasPriorHistory,
  };
}

/**
 * Computes consecutive scheduled-day streak for a single habit.
 * Rest days (weekdays outside `scheduleDays`) never break the streak.
 */
export function computeHabitStreak(
  scheduleDays: ReadonlyArray<number>,
  completedDates: ReadonlySet<string>,
  logicalToday: string,
  lookbackDays = 120,
): number {
  const scheduledSet = new Set(scheduleDays.length > 0 ? scheduleDays : [1, 2, 3, 4, 5, 6, 7]);
  let streak = 0;

  if (completedDates.has(logicalToday)) {
    streak++;
  }

  for (let i = 1; i <= lookbackDays; i++) {
    const d = addDays(logicalToday, -i);
    if (completedDates.has(d)) {
      streak++;
    } else if (!scheduledSet.has(getIsoWeekday(d))) {
      // Rest day — keep chain intact
      continue;
    } else {
      break;
    }
  }

  return streak;
}

/** Returns coarse time-of-day period respecting `dayResetHour` (default 4 AM). */
export function getDayPeriod(now: Date = new Date(), dayResetHour = 4): DayPeriod {
  const h = now.getHours();
  if (h >= 18 || h < dayResetHour) return 'evening';
  if (h >= 12) return 'midday';
  return 'morning';
}

/** Minutes remaining until the next logical day reset (default 4:00 AM). */
export function getRemainingDayMinutes(now: Date = new Date(), dayResetHour = 4): number {
  const reset = new Date(now.getTime());
  reset.setHours(dayResetHour, 0, 0, 0);
  if (now.getHours() >= dayResetHour) {
    reset.setDate(reset.getDate() + 1);
  }
  return Math.max(0, Math.round((reset.getTime() - now.getTime()) / 60_000));
}

export interface RecentSleepLogInput {
  date: string;
  sleepStart: string | Date | null | undefined;
  sleepEnd: string | Date | null | undefined;
}

export interface RecentSleepStats {
  avg3dHours: number | null;
  recentSleepDays: number;
  bedtimeDriftMins: number | null;
  bedtimeSampleCount: number;
}

function toIsoMaybe(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : val;
}

/**
 * Computes recent 3-day average sleep duration and 5-day average absolute bedtime deviation (mins).
 * Uses wall-clock UTC hours matching `toWallClockUtcIso` and `insights.ts`.
 */
export function computeRecentSleepStats(
  logs: ReadonlyArray<RecentSleepLogInput>,
  referenceDate: string,
): RecentSleepStats {
  const min3d = addDays(referenceDate, -2);
  const min5d = addDays(referenceDate, -4);

  const sleep3dHours: number[] = [];
  const bedtimes5d: number[] = [];

  for (const log of logs) {
    if (log.date > referenceDate || log.date < min5d) continue;
    const startIso = toIsoMaybe(log.sleepStart);
    const endIso = toIsoMaybe(log.sleepEnd);

    if (log.date >= min3d) {
      const mins = calculateSleepMinutes(startIso, endIso);
      if (mins != null && mins > 0) {
        sleep3dHours.push(mins / 60);
      }
    }

    if (startIso) {
      const d = new Date(startIso);
      if (!Number.isNaN(d.getTime())) {
        const h = d.getUTCHours() + d.getUTCMinutes() / 60;
        bedtimes5d.push(h < 12 ? h + 24 : h);
      }
    }
  }

  const avg3dHours =
    sleep3dHours.length >= 2
      ? Math.round((sleep3dHours.reduce((a, b) => a + b, 0) / sleep3dHours.length) * 10) / 10
      : null;

  let bedtimeDriftMins: number | null = null;
  if (bedtimes5d.length >= 3) {
    const mean = bedtimes5d.reduce((a, b) => a + b, 0) / bedtimes5d.length;
    const avgAbsDev = bedtimes5d.reduce((a, b) => a + Math.abs(b - mean), 0) / bedtimes5d.length;
    bedtimeDriftMins = Math.round(avgAbsDev * 60);
  }

  return {
    avg3dHours,
    recentSleepDays: sleep3dHours.length,
    bedtimeDriftMins,
    bedtimeSampleCount: bedtimes5d.length,
  };
}

export interface WeeklyResetWindow {
  active: boolean;
  reviewWeekKey: string;
  nextWeekKey: string;
  reviewEndDate: string;
}

/**
 * Determines whether the proactive Weekly Reset ("Seal the Week") window is open:
 * - Sunday evening (>= 17:00 local): reviews current week, arms next week (Mon..Sun).
 * - Monday morning (< 14:00 local): reviews just-finished week, arms current week.
 */
export function getWeeklyResetTarget(
  logicalDate: string,
  now: Date = new Date(),
): WeeklyResetWindow {
  const weekday = getIsoWeekday(logicalDate);
  const hour = now.getHours();

  if (weekday === 7) {
    return {
      active: hour >= 17,
      reviewWeekKey: getIsoWeekKey(logicalDate),
      nextWeekKey: getIsoWeekKey(addDays(logicalDate, 1)),
      reviewEndDate: logicalDate,
    };
  }

  if (weekday === 1) {
    const prevSunday = addDays(logicalDate, -1);
    return {
      active: hour < 14,
      reviewWeekKey: getIsoWeekKey(prevSunday),
      nextWeekKey: getIsoWeekKey(logicalDate),
      reviewEndDate: prevSunday,
    };
  }

  return {
    active: false,
    reviewWeekKey: getIsoWeekKey(logicalDate),
    nextWeekKey: getIsoWeekKey(addDays(logicalDate, 7)),
    reviewEndDate: logicalDate,
  };
}

export type DailySignalKind =
  | 'weekly_reset'
  | 'morning_brief'
  | 'first_move'
  | 'phone_drift'
  | 'stuck_task'
  | 'sleep_drift'
  | 'recovery'
  | 'yesterday_unsealed';

export interface DailySignal {
  id: string;
  kind: DailySignalKind;
  priority: number;
  label: string;
  headline: string;
  detail?: string;
  taskId?: string;
  taskTitle?: string;
  rolloverCount?: number;
  phoneMins?: number;
  avgSleepHours?: number | null;
  bedtimeDriftMins?: number | null;
  weekKey?: string;
  nextWeekKey?: string;
  yesterdayDate?: string;
  yesterdayNext?: string;
  suggestedTop3?: Array<{ title: string; taskId?: string | null }>;
}

export interface DetectDailySignalsInput {
  date: string;
  yesterdayDate: string;
  dayPeriod: DayPeriod;
  todayTier: DayTier;
  top3Done: number;
  top3Total: number;
  todayFocusMins: number;
  phoneMins: number | null;
  openTasks: ReadonlyArray<{
    id: string;
    title: string;
    status: string;
    rolloverCount: number;
  }>;
  sleepStats: RecentSleepStats;
  yesterdayNext: string;
  top3AlreadyHasNext: boolean;
  missedYesterday: boolean;
  yesterdayShutdownDone: boolean;
  morningBrief?: {
    headline: string;
    advice: string;
    suggestedTop3: Array<{ title: string; taskId?: string | null }>;
  } | null;
  weeklyReset?: {
    active: boolean;
    sealed: boolean;
    reviewWeekKey: string;
    nextWeekKey: string;
  } | null;
  thresholds?: {
    phoneDriftMins?: number;
    stuckRolloverCount?: number;
    lowSleepHours?: number;
    bedtimeDriftMins?: number;
  };
}

/**
 * Priority-ordered proactive signal detector for the single-slot Daily Signal Strip.
 * Pure, deterministic, anti-guilt — emits only when real thresholds cross.
 */
export function detectDailySignals(input: DetectDailySignalsInput): DailySignal[] {
  const phoneLimit = input.thresholds?.phoneDriftMins ?? 120;
  const rolloverLimit = input.thresholds?.stuckRolloverCount ?? 3;
  const lowSleepLimit = input.thresholds?.lowSleepHours ?? 6.0;
  const driftLimit = input.thresholds?.bedtimeDriftMins ?? 60;

  const signals: DailySignal[] = [];

  // 1. Proactive Weekly Reset (Sunday evening / Monday morning until sealed)
  if (input.weeklyReset?.active && !input.weeklyReset.sealed) {
    signals.push({
      id: `weekly_reset:${input.weeklyReset.reviewWeekKey}`,
      kind: 'weekly_reset',
      priority: 10,
      label: `Weekly Reset · ${input.weeklyReset.reviewWeekKey}`,
      headline: 'Seal last week & arm next week’s targets',
      detail: '2-minute review of wins, habit drop-offs, stuck tasks, and next week’s focus.',
      weekKey: input.weeklyReset.reviewWeekKey,
      nextWeekKey: input.weeklyReset.nextWeekKey,
    });
  }

  // 2. Morning Brief (AI-synthesized) OR First Move from last night
  if (input.morningBrief && (input.dayPeriod !== 'evening' || input.top3Total < 3)) {
    signals.push({
      id: `morning_brief:${input.date}`,
      kind: 'morning_brief',
      priority: 20,
      label: 'Daily Brief',
      headline: input.morningBrief.headline,
      detail: input.morningBrief.advice,
      suggestedTop3: input.morningBrief.suggestedTop3,
    });
  } else if (input.yesterdayNext.trim() && !input.top3AlreadyHasNext) {
    signals.push({
      id: `first_move:${input.date}`,
      kind: 'first_move',
      priority: 22,
      label: 'First Move From Last Night',
      headline: input.yesterdayNext.trim(),
      yesterdayNext: input.yesterdayNext.trim(),
    });
  }

  // 3. Phone vs. Focus Drift
  if (
    input.phoneMins != null &&
    input.phoneMins >= phoneLimit &&
    input.top3Done === 0 &&
    input.todayFocusMins < 25
  ) {
    const h = Math.floor(input.phoneMins / 60);
    const m = input.phoneMins % 60;
    const phoneLabel = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
    signals.push({
      id: `phone_drift:${input.date}`,
      kind: 'phone_drift',
      priority: 30,
      label: 'Focus Drift Detected',
      headline: `${phoneLabel} on phone · 0/${Math.max(input.top3Total, 3)} Top 3 started`,
      detail: 'Reset the loop with a single distraction-free sprint.',
      phoneMins: input.phoneMins,
    });
  }

  // 4. Stuck Task Detector (highest rolloverCount >= 3 among open tasks)
  const stuckCandidates = input.openTasks
    .filter((t) => t.status === 'todo' && t.rolloverCount >= rolloverLimit)
    .sort((a, b) => b.rolloverCount - a.rolloverCount);
  const topStuck = stuckCandidates[0];
  if (topStuck) {
    signals.push({
      id: `stuck_task:${topStuck.id}`,
      kind: 'stuck_task',
      priority: 40,
      label: `Stuck Task · Rolled ${topStuck.rolloverCount}×`,
      headline: topStuck.title,
      detail: 'Shrink it into a 15-min starter, move to Backlog, or drop it.',
      taskId: topStuck.id,
      taskTitle: topStuck.title,
      rolloverCount: topStuck.rolloverCount,
    });
  }

  // 5. Sleep / Bedtime Drift Detector
  const hasLowSleep =
    input.sleepStats.avg3dHours != null && input.sleepStats.avg3dHours < lowSleepLimit;
  const hasBedDrift =
    input.sleepStats.bedtimeDriftMins != null && input.sleepStats.bedtimeDriftMins >= driftLimit;
  if (hasLowSleep || hasBedDrift) {
    const parts: string[] = [];
    if (hasLowSleep && input.sleepStats.avg3dHours != null) {
      parts.push(`3d sleep avg ${input.sleepStats.avg3dHours}h`);
    }
    if (hasBedDrift && input.sleepStats.bedtimeDriftMins != null) {
      parts.push(`bedtime drift ±${input.sleepStats.bedtimeDriftMins}m`);
    }
    signals.push({
      id: `sleep_drift:${input.date}`,
      kind: 'sleep_drift',
      priority: 50,
      label: 'Recovery Signal',
      headline: `${parts.join(' · ')} — protect today’s bandwidth`,
      detail: 'Keep Top 3 lean and lock in an earlier evening wind-down.',
      avgSleepHours: input.sleepStats.avg3dHours,
      bedtimeDriftMins: input.sleepStats.bedtimeDriftMins,
    });
  }

  // 6. Anti-Guilt Recovery ("Never Miss Twice")
  if (input.missedYesterday && input.todayTier === 'empty') {
    signals.push({
      id: `recovery:${input.date}`,
      kind: 'recovery',
      priority: 60,
      label: 'Never Miss Twice',
      headline: 'Fresh day — one priority or habit lights your momentum back up.',
    });
  }

  // 7. Yesterday Unsealed Grace Window
  if (!input.yesterdayShutdownDone && input.dayPeriod !== 'evening') {
    signals.push({
      id: `yesterday_unsealed:${input.yesterdayDate}`,
      kind: 'yesterday_unsealed',
      priority: 70,
      label: 'Yesterday Unsealed · 1-Day Grace Window',
      headline: 'Forgot to log anything last night? Review yesterday before it seals.',
      yesterdayDate: input.yesterdayDate,
    });
  }

  return signals.sort((a, b) => a.priority - b.priority);
}
