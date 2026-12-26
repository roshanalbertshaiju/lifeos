import { describe, expect, it } from 'vitest';
import {
  addDays,
  calculateEpley1RM,
  calculateSleepMinutes,
  computeDailyScore,
  computeDayTier,
  computeEffectiveLoadKg,
  computeHabitStreak,
  computeMomentumStats,
  computeNextRecurrenceDate,
  computeRecentSleepStats,
  computeRollingAverage,
  detectDailySignals,
  diffDays,
  evaluateSetPRs,
  extractWorkingGhostSets,
  formatMinutesAsHm,
  formatWaterVolume,
  getDayPeriod,
  getIsoWeekday,
  getIsoWeekKey,
  getLogicalDate,
  getLogicalDateFromUtcTimestamp,
  getLogicalDayUtcBounds,
  getMonthKey,
  getRemainingDayMinutes,
  getSleepTargetDate,
  getWeeklyResetTarget,
  isBedtimeWindow,
  parseQuickTaskInput,
  parseWallClockUtcToLocal,
  resolveBedtimeLocal,
  resolveWakeTimeLocal,
  shouldPromptMorningCheckin,
  toWallClockUtcIso,
} from './domain/index.js';
import {
  createHabitSchema,
  isoDateSchema,
  isoMonthSchema,
  updateHabitSchema,
  updateLibraryItemSchema,
  updateProjectSchema,
  updateVaultNoteSchema,
  upsertHabitLogSchema,
} from './validators.js';

describe('domain utilities', () => {
  it('respects logical day reset hour past midnight', () => {
    const lateNight = new Date(2026, 11, 26, 1, 30, 0);
    expect(getLogicalDate(lateNight, 4)).toBe('2026-12-25');

    const morning = new Date(2026, 11, 26, 6, 15, 0);
    expect(getLogicalDate(morning, 4)).toBe('2026-12-26');
  });

  it('handles calendar day arithmetic, diffs, and ISO week/month keys', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-12-25', '2026-12-29')).toBe(4);
    expect(getIsoWeekday('2026-12-25')).toBe(5);
    expect(getIsoWeekKey('2026-12-25')).toBe('2026-W52');
    expect(getMonthKey('2026-12-25')).toBe('2026-12');
  });

  it('computes recurrence dates across daily, weekdays, custom weekdays, and after-completion intervals', () => {
    expect(computeNextRecurrenceDate('daily', '2026-12-25')).toBe('2026-12-26');
    // Friday -> Monday for weekdays
    expect(computeNextRecurrenceDate('weekdays', '2026-12-25')).toBe('2026-12-28');
    expect(computeNextRecurrenceDate('weekly:1,3,5', '2026-12-25')).toBe('2026-12-28');
    expect(computeNextRecurrenceDate('every:7d', '2026-12-20', '2026-12-25')).toBe('2027-01-01');
    expect(computeNextRecurrenceDate('monthly', '2026-12-15')).toBe('2027-01-15');
  });

  it('computes sleep duration across midnight timestamps', () => {
    const mins = calculateSleepMinutes('2026-12-24T23:35:00.000Z', '2026-12-25T07:15:00.000Z');
    expect(mins).toBe(460);
    expect(formatMinutesAsHm(mins)).toBe('7h 40m');
  });

  it('resolves bedtime, target wake date, wake time, and morning check-in trigger cleanly', () => {
    const eveningBed = new Date(2026, 11, 25, 23, 15, 0);
    expect(toWallClockUtcIso(eveningBed)).toBe('2026-12-25T23:15:00.000Z');
    expect(getSleepTargetDate(eveningBed)).toBe('2026-12-26');

    const afterMidnightBed = new Date(2026, 11, 26, 1, 20, 0);
    expect(getSleepTargetDate(afterMidnightBed)).toBe('2026-12-26');

    const parsed = parseWallClockUtcToLocal('2026-12-25T23:15:00.000Z');
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(11);
    expect(parsed?.getDate()).toBe(25);
    expect(parsed?.getHours()).toBe(23);
    expect(parsed?.getMinutes()).toBe(15);

    // Picking 00:30 when now is 23:15 resolves to next calendar day 00:30
    const nextDayBed = resolveBedtimeLocal(new Date(2026, 11, 25, 23, 15, 0), 0, 30);
    expect(nextDayBed.getDate()).toBe(26);
    expect(nextDayBed.getHours()).toBe(0);
    expect(nextDayBed.getMinutes()).toBe(30);

    // Picking 23:30 when now is 01:00 resolves to previous calendar day 23:30
    const prevDayBed = resolveBedtimeLocal(new Date(2026, 11, 26, 1, 0, 0), 23, 30);
    expect(prevDayBed.getDate()).toBe(25);
    expect(prevDayBed.getHours()).toBe(23);

    // Wake time stays strictly after bedtime
    const wake = resolveWakeTimeLocal(eveningBed, 7, 10, new Date(2026, 11, 26, 7, 15, 0));
    expect(toWallClockUtcIso(wake)).toBe('2026-12-26T07:10:00.000Z');

    // Should NOT prompt 10 minutes after going to sleep, SHOULD prompt next morning
    expect(
      shouldPromptMorningCheckin(eveningBed, '2026-12-26', new Date(2026, 11, 25, 23, 25, 0), 4),
    ).toBe(false);
    expect(
      shouldPromptMorningCheckin(eveningBed, '2026-12-26', new Date(2026, 11, 26, 6, 45, 0), 4),
    ).toBe(true);

    // Bedtime CTA window: hidden during daytime, visible 20:00..03:59
    expect(isBedtimeWindow(new Date(2026, 11, 26, 10, 30, 0), 4)).toBe(false);
    expect(isBedtimeWindow(new Date(2026, 11, 26, 19, 59, 0), 4)).toBe(false);
    expect(isBedtimeWindow(new Date(2026, 11, 26, 20, 0, 0), 4)).toBe(true);
    expect(isBedtimeWindow(new Date(2026, 11, 26, 1, 30, 0), 4)).toBe(true);
    expect(isBedtimeWindow(new Date(2026, 11, 26, 4, 0, 0), 4)).toBe(false);

    expect(formatWaterVolume(0)).toBe('0 ml');
    expect(formatWaterVolume(750)).toBe('750 ml');
    expect(formatWaterVolume(1000)).toBe('1L');
    expect(formatWaterVolume(1250)).toBe('1.25L');
    expect(formatWaterVolume(2500)).toBe('2.5L');
  });

  it('computes Epley 1RM accurately', () => {
    expect(calculateEpley1RM(100, 1)).toBe(100);
    expect(calculateEpley1RM(100, 6)).toBe(120);
  });

  it('parses natural-language quick task input', () => {
    const parsed = parseQuickTaskInput('Finish Drizzle schema #work @tomorrow !top3', '2026-12-25');
    expect(parsed).toEqual({
      title: 'Finish Drizzle schema',
      listName: 'Work',
      scheduledDate: '2026-12-26',
      isTop3: true,
    });
  });

  it('evaluates workout PRs excluding warmups and supporting weighted_bw assisted/added loads', () => {
    expect(computeEffectiveLoadKg('weighted_bw', 20, 74)).toBe(94);
    expect(computeEffectiveLoadKg('weighted_bw', -15, 74)).toBe(59);

    const history = [
      { weightKg: 20, reps: 8, durationSec: null, tag: 'working' as const, bodyweightKg: 74 },
    ];
    // Warmup set never triggers a PR
    expect(
      evaluateSetPRs(
        { weightKg: 30, reps: 10, durationSec: null, tag: 'warmup', bodyweightKg: 74 },
        history,
        'weighted_bw',
      ),
    ).toEqual([]);

    // Heavier working set triggers weight, 1rm, and volume PRs
    const prs = evaluateSetPRs(
      { weightKg: 22.5, reps: 8, durationSec: null, tag: 'working', bodyweightKg: 74 },
      history,
      'weighted_bw',
    );
    expect(prs).toContain('weight');
    expect(prs).toContain('1rm');
    expect(prs).toContain('volume');

    // Working-set ghost extraction excludes warmups
    const ghosts = extractWorkingGhostSets([
      { setNo: 1, tag: 'warmup' as const },
      { setNo: 2, tag: 'working' as const },
      { setNo: 3, tag: 'failure' as const },
    ]);
    expect(ghosts.map((g) => g.setNo)).toEqual([2, 3]);
  });

  it('computes 7-day rolling bodyweight average cleanly across missing days', () => {
    const out = computeRollingAverage(
      [
        { date: '2026-12-23', value: 74.0 },
        { date: '2026-12-24', value: null },
        { date: '2026-12-25', value: 74.4 },
      ],
      7,
    );
    expect(out[2]!.rollingAvg).toBe(74.2);
  });

  it('computes unified daily score, redistribution when Top 3 empty, and anti-guilt day tiers', () => {
    const perfect = {
      top3Done: 3,
      top3Total: 3,
      habitsDone: 4,
      habitsTotal: 4,
      sleepLogged: true,
      waterMl: 2500,
      waterTargetMl: 2500,
      shutdownDone: true,
    };
    expect(computeDailyScore(perfect)).toBe(100);
    expect(computeDayTier(perfect)).toBe('full_sweep');

    // Redistributes Top 3 weight cleanly when no Top 3 tasks are scheduled
    const noTop3 = {
      top3Done: 0,
      top3Total: 0,
      habitsDone: 4,
      habitsTotal: 4,
      sleepLogged: true,
      waterMl: 2500,
      waterTargetMl: 2500,
      shutdownDone: true,
    };
    expect(computeDailyScore(noTop3)).toBe(100);
    expect(computeDayTier(noTop3)).toBe('full_sweep');

    // "Showed up" floor: 1 Top 3 done keeps the day active even if habits/vitals incomplete
    const floorDay = {
      top3Done: 1,
      top3Total: 3,
      habitsDone: 0,
      habitsTotal: 4,
      sleepLogged: false,
      waterMl: 500,
      waterTargetMl: 2500,
      shutdownDone: false,
    };
    expect(computeDayTier(floorDay)).toBe('showed_up');

    const emptyDay = {
      top3Done: 0,
      top3Total: 3,
      habitsDone: 0,
      habitsTotal: 4,
      sleepLogged: false,
      waterMl: 0,
      waterTargetMl: 2500,
      shutdownDone: false,
    };
    expect(computeDailyScore(emptyDay)).toBe(0);
    expect(computeDayTier(emptyDay)).toBe('empty');
  });

  it('computes anti-guilt active streak, 14d momentum, and missedYesterday accurately', () => {
    // Today not started yet, but prior 3 days active -> streak stays 3!
    const statsMorning = computeMomentumStats(
      [
        { date: '2026-12-23', tier: 'showed_up' },
        { date: '2026-12-24', tier: 'strong' },
        { date: '2026-12-25', tier: 'full_sweep' },
        { date: '2026-12-26', tier: 'empty' },
      ],
      '2026-12-26',
    );
    expect(statsMorning.activeStreak).toBe(3);
    expect(statsMorning.missedYesterday).toBe(false);
    expect(statsMorning.momentum14dPct).toBe(Math.round((3 / 14) * 100));

    // Yesterday missed, prior history exists -> streak 0, missedYesterday true
    const statsMissed = computeMomentumStats(
      [
        { date: '2026-12-23', tier: 'strong' },
        { date: '2026-12-24', tier: 'strong' },
        { date: '2026-12-25', tier: 'empty' },
        { date: '2026-12-26', tier: 'empty' },
      ],
      '2026-12-26',
    );
    expect(statsMissed.activeStreak).toBe(0);
    expect(statsMissed.missedYesterday).toBe(true);
  });

  it('computes per-habit streaks while respecting unscheduled rest days', () => {
    // Mon/Wed/Fri habit (1, 3, 5). Today = Sat 2026-12-26 (weekday 6, rest day)
    // Completed Fri Dec 25, Wed Dec 23, Mon Dec 21 -> streak = 3 (Tue & Thu rest days skipped!)
    const completed = new Set(['2026-12-25', '2026-12-23', '2026-12-21']);
    expect(computeHabitStreak([1, 3, 5], completed, '2026-12-26')).toBe(3);

    // If Wed Dec 23 was missed, streak stops at 1 (Fri Dec 25 only)
    const broken = new Set(['2026-12-25', '2026-12-21']);
    expect(computeHabitStreak([1, 3, 5], broken, '2026-12-26')).toBe(1);
  });

  it('resolves day periods and remaining logical day minutes', () => {
    expect(getDayPeriod(new Date(2026, 11, 26, 8, 30), 4)).toBe('morning');
    expect(getDayPeriod(new Date(2026, 11, 26, 14, 0), 4)).toBe('midday');
    expect(getDayPeriod(new Date(2026, 11, 26, 20, 15), 4)).toBe('evening');
    expect(getDayPeriod(new Date(2026, 11, 26, 1, 30), 4)).toBe('evening');
    expect(getRemainingDayMinutes(new Date(2026, 11, 26, 22, 0), 4)).toBe(360);
    expect(getRemainingDayMinutes(new Date(2026, 11, 26, 2, 30), 4)).toBe(90);
  });

  it('computes 3-day sleep avg and 5-day bedtime drift accurately', () => {
    const stats = computeRecentSleepStats(
      [
        {
          date: '2026-12-26',
          sleepStart: '2026-12-26T01:30:00.000Z',
          sleepEnd: '2026-12-26T07:00:00.000Z', // 5.5h
        },
        {
          date: '2026-12-25',
          sleepStart: '2026-12-24T22:30:00.000Z',
          sleepEnd: '2026-12-25T04:00:00.000Z', // 5.5h
        },
        {
          date: '2026-12-24',
          sleepStart: '2026-12-24T01:30:00.000Z',
          sleepEnd: '2026-12-24T07:30:00.000Z', // 6.0h
        },
      ],
      '2026-12-26',
    );
    expect(stats.avg3dHours).toBe(5.7);
    expect(stats.recentSleepDays).toBe(3);
    expect(stats.bedtimeDriftMins).toBeGreaterThanOrEqual(60);
  });

  it('activates weekly reset window on Sunday evening and Monday morning only', () => {
    // 2026-12-27 is Sunday, 2026-12-28 is Monday
    const sunAfternoon = getWeeklyResetTarget('2026-12-27', new Date(2026, 11, 27, 14, 0));
    expect(sunAfternoon.active).toBe(false);

    const sunEvening = getWeeklyResetTarget('2026-12-27', new Date(2026, 11, 27, 19, 0));
    expect(sunEvening.active).toBe(true);
    expect(sunEvening.reviewWeekKey).toBe(getIsoWeekKey('2026-12-27'));
    expect(sunEvening.nextWeekKey).toBe(getIsoWeekKey('2026-12-28'));

    const monMorning = getWeeklyResetTarget('2026-12-28', new Date(2026, 11, 28, 9, 30));
    expect(monMorning.active).toBe(true);
    expect(monMorning.reviewWeekKey).toBe(getIsoWeekKey('2026-12-27'));
    expect(monMorning.nextWeekKey).toBe(getIsoWeekKey('2026-12-28'));

    const monEvening = getWeeklyResetTarget('2026-12-28', new Date(2026, 11, 28, 16, 0));
    expect(monEvening.active).toBe(false);
  });

  it('detects prioritized friction signals and suppresses false positives', () => {
    const signals = detectDailySignals({
      date: '2026-12-27',
      yesterdayDate: '2026-12-26',
      dayPeriod: 'midday',
      todayTier: 'empty',
      top3Done: 0,
      top3Total: 3,
      todayFocusMins: 10,
      phoneMins: 145,
      openTasks: [
        { id: 't1', title: 'Normal task', status: 'todo', rolloverCount: 1 },
        { id: 't2', title: 'Chronic task', status: 'todo', rolloverCount: 4 },
        { id: 't3', title: 'Done chronic', status: 'done', rolloverCount: 5 },
      ],
      sleepStats: {
        avg3dHours: 5.4,
        recentSleepDays: 3,
        bedtimeDriftMins: 75,
        bedtimeSampleCount: 4,
      },
      yesterdayNext: 'Ship weekly reset',
      top3AlreadyHasNext: false,
      missedYesterday: true,
      yesterdayShutdownDone: false,
      weeklyReset: {
        active: true,
        sealed: false,
        reviewWeekKey: '2026-W52',
        nextWeekKey: '2026-W53',
      },
    });

    expect(signals.map((s) => s.kind)).toEqual([
      'weekly_reset',
      'first_move',
      'phone_drift',
      'stuck_task',
      'sleep_drift',
      'recovery',
      'yesterday_unsealed',
    ]);
    expect(signals.find((s) => s.kind === 'stuck_task')?.taskId).toBe('t2');

    // Suppress phone_drift once 1 Top 3 is done or >= 25m focus logged, and suppress weekly_reset when sealed
    const suppressed = detectDailySignals({
      date: '2026-12-27',
      yesterdayDate: '2026-12-26',
      dayPeriod: 'midday',
      todayTier: 'showed_up',
      top3Done: 1,
      top3Total: 3,
      todayFocusMins: 30,
      phoneMins: 180,
      openTasks: [{ id: 't1', title: 'Fresh', status: 'todo', rolloverCount: 2 }],
      sleepStats: {
        avg3dHours: 7.4,
        recentSleepDays: 3,
        bedtimeDriftMins: 20,
        bedtimeSampleCount: 4,
      },
      yesterdayNext: '',
      top3AlreadyHasNext: false,
      missedYesterday: false,
      yesterdayShutdownDone: true,
      weeklyReset: {
        active: true,
        sealed: true,
        reviewWeekKey: '2026-W52',
        nextWeekKey: '2026-W53',
      },
    });
    expect(suppressed).toEqual([]);
  });

  it('rejects calendar-invalid dates and months while accepting valid ones', () => {
    expect(isoDateSchema.safeParse('2026-12-27').success).toBe(true);
    expect(isoDateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(isoDateSchema.safeParse('2026-02-31').success).toBe(false);
    expect(isoDateSchema.safeParse('2026-13-01').success).toBe(false);
    expect(isoMonthSchema.safeParse('2026-01').success).toBe(true);
    expect(isoMonthSchema.safeParse('2026-12').success).toBe(true);
    expect(isoMonthSchema.safeParse('2026-00').success).toBe(false);
    expect(isoMonthSchema.safeParse('2026-13').success).toBe(false);
  });

  it('clamps monthly recurrence dates to month end without overflow', () => {
    expect(computeNextRecurrenceDate('monthly', '2026-01-31')).toBe('2026-02-28');
    expect(computeNextRecurrenceDate('monthly', '2024-01-31')).toBe('2024-02-29');
    expect(computeNextRecurrenceDate('monthly', '2026-12-31')).toBe('2027-01-31');
  });

  it('strips id from PATCH update schemas and enforces numeric(8,2) bounds', () => {
    const fakeId = '11111111-1111-4111-8111-111111111111';
    expect('id' in updateHabitSchema.parse({ id: fakeId, name: 'Read' })).toBe(false);
    expect('id' in updateProjectSchema.parse({ id: fakeId, title: 'Ship' })).toBe(false);
    expect('id' in updateLibraryItemSchema.parse({ id: fakeId, title: 'Book' })).toBe(false);
    expect('id' in updateVaultNoteSchema.parse({ id: fakeId, title: 'Note' })).toBe(false);

    expect(createHabitSchema.safeParse({ name: 'Big', targetValue: 1_000_000 }).success).toBe(false);
    expect(upsertHabitLogSchema.safeParse({ date: '2026-12-27', value: 1_000_000 }).success).toBe(false);
    expect(upsertHabitLogSchema.safeParse({ date: '2026-12-27', value: 999_999.99 }).success).toBe(true);
  });

  it('produces non-overlapping half-open logical day UTC bounds', () => {
    const day1 = getLogicalDayUtcBounds('2026-12-25', 4);
    const day2 = getLogicalDayUtcBounds('2026-12-26', 4);
    expect(day1.end.toISOString()).toBe(day2.start.toISOString());
    expect(getLogicalDateFromUtcTimestamp(new Date('2026-12-26T02:30:00.000Z'), 4)).toBe('2026-12-25');
    expect(getLogicalDateFromUtcTimestamp(new Date('2026-12-26T04:00:00.000Z'), 4)).toBe('2026-12-26');
  });
});
