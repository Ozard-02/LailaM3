import { describe, expect, it } from 'vitest';
import { nextWholeSecondDelay } from '@/core/audio/progress';

describe('nextWholeSecondDelay', () => {
  it('schedules a whole second ahead at an exact second', () => {
    expect(nextWholeSecondDelay(0)).toBe(1000);
    expect(nextWholeSecondDelay(12)).toBe(1000);
  });

  it('returns the remaining fraction between seconds', () => {
    expect(nextWholeSecondDelay(10.25)).toBeCloseTo(750);
    expect(nextWholeSecondDelay(10.9)).toBeCloseTo(100);
    expect(nextWholeSecondDelay(59.999)).toBeCloseTo(1);
  });

  it('never returns a negative delay or crashes on bad input', () => {
    expect(nextWholeSecondDelay(-4)).toBe(1000);
    expect(nextWholeSecondDelay(Number.NaN)).toBe(1000);
    expect(nextWholeSecondDelay(Number.POSITIVE_INFINITY)).toBe(1000);
    expect(nextWholeSecondDelay(undefined)).toBe(1000);
    expect(nextWholeSecondDelay(10.999)).toBeGreaterThanOrEqual(0);
  });
});
