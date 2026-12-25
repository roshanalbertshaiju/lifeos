import { describe, expect, it } from 'vitest';
import {
  addDays,
  calculateEpley1RM,
  calculateSleepMinutes,
  diffDays,
  formatMinutesAsHm,
  getIsoWeekday,
  getLogicalDate,
  parseQuickTaskInput,
} from './domain/index.js';

describe('domain utilities', () => {
  it('respects logical day reset hour past midnight', () => {
    const lateNight = new Date(2026, 11, 26, 1, 30, 0); // Dec 26 01:30 local
    expect(getLogicalDate(lateNight, 4)).toBe('2026-12-25');

    const morning = new Date(2026, 11, 26, 6, 15, 0); // Dec 26 06:15 local
    expect(getLogicalDate(morning, 4)).toBe('2026-12-26');
  });

  it('handles calendar day arithmetic and diffs cleanly', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-12-25', '2026-12-29')).toBe(4);
    expect(getIsoWeekday('2026-12-25')).toBe(5); // Friday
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
});
