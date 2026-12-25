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
  getIsoWeekday,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
  parseQuickTaskInput,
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
