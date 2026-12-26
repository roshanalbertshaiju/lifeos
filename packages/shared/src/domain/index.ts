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
