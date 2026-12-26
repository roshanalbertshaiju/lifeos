import { describe, expect, it } from 'vitest';
import {
  addDays,
  calculateEpley1RM,
  calculateSleepMinutes,
  computeEffectiveLoadKg,
  computeNextRecurrenceDate,
  computeRollingAverage,
  diffDays,
  evaluateSetPRs,
  extractWorkingGhostSets,
  formatMinutesAsHm,
  formatWaterVolume,
  getIsoWeekday,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
  getSleepTargetDate,
  isBedtimeWindow,
  parseQuickTaskInput,
  parseWallClockUtcToLocal,
  resolveBedtimeLocal,
  resolveWakeTimeLocal,
  shouldPromptMorningCheckin,
  toWallClockUtcIso,
} from './domain/index.js';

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
});
