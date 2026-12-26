import { describe, expect, it } from 'vitest';
import {
  computeNextRecurrenceDate,
  createFocusSessionSchema,
  createVaultNoteSchema,
  isoDateSchema,
  weeklyResetCommitSchema,
} from '@daily-os/shared';

describe('Web client payload contract invariants', () => {
  it('enforces focus session duration clamp matching createFocusSessionSchema (1..600)', () => {
    const clampDuration = (totalElapsedSec: number) =>
      Math.min(600, Math.max(1, Math.round(totalElapsedSec / 60)));

    expect(createFocusSessionSchema.safeParse({ durationMins: clampDuration(5) }).success).toBe(true);
    expect(createFocusSessionSchema.safeParse({ durationMins: clampDuration(99_999) }).success).toBe(true);
    expect(createFocusSessionSchema.safeParse({ durationMins: 601 }).success).toBe(false);
  });

  it('caps weekly reset nextWeekTargets to 6 items', () => {
    const seven = Array.from({ length: 7 }, (_, i) => `Target ${i + 1}`);
    expect(
      weeklyResetCommitSchema.safeParse({
        weekKey: '2026-W52',
        nextWeekKey: '2026-W53',
        nextWeekTargets: seven,
      }).success,
    ).toBe(false);
    expect(
      weeklyResetCommitSchema.safeParse({
        weekKey: '2026-W52',
        nextWeekKey: '2026-W53',
        nextWeekTargets: seven.slice(0, 6),
      }).success,
    ).toBe(true);
  });

  it('resolves non-empty quick note title when input starts with delimiter', () => {
    const raw = '| Body content after pipe';
    const [titlePart, ...bodyParts] = raw.split('|');
    const resolvedTitle = (titlePart ?? '').trim() || raw.slice(0, 120);
    expect(
      createVaultNoteSchema.safeParse({
        title: resolvedTitle,
        contentMd: bodyParts.join('|').trim(),
        tags: ['quick-capture'],
      }).success,
    ).toBe(true);
  });

  it('validates calendar dates and monthly recurrence clamping', () => {
    expect(isoDateSchema.safeParse('2026-02-31').success).toBe(false);
    expect(computeNextRecurrenceDate('monthly', '2026-01-31')).toBe('2026-02-28');
  });
});
