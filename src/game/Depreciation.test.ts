import { describe, expect, it } from 'vitest';
import {
  depreciateFraction,
  sellValue,
  DEPRECIATION_MIN,
  DEPRECIATION_GRACE_PERIOD,
  DEPRECIATION_MAX_AGE,
} from './Depreciation.ts';

// Tests mirror the reference's Depreciation::Depreciate / Value (the "Default"
// gamerules preset, data/gamerules.txt): full value through the grace period,
// a daily decay times a linear taper down to the minimum at max age, and the
// minimum for items with no purchase record.

describe('depreciateFraction', () => {
  it('is full value through the grace period', () => {
    expect(depreciateFraction(0)).toBe(1);
    expect(depreciateFraction(DEPRECIATION_GRACE_PERIOD)).toBe(1);
  });

  it('decays after the grace period (the reference formula)', () => {
    const age = DEPRECIATION_GRACE_PERIOD + 1;
    const expected = DEPRECIATION_MIN + (1 - DEPRECIATION_MIN)
      * Math.pow(0.997, 1) * ((DEPRECIATION_MAX_AGE - 1) / DEPRECIATION_MAX_AGE);
    expect(depreciateFraction(age)).toBeCloseTo(expected, 10);
  });

  it('decreases monotonically towards the minimum', () => {
    let prev = depreciateFraction(0);
    for (let age = 1; age <= 1200; age += 7) {
      const value = depreciateFraction(age);
      expect(value).toBeLessThanOrEqual(prev);
      prev = value;
    }
  });

  it('reaches the minimum at max age and stays there', () => {
    const maxAge = DEPRECIATION_MAX_AGE + DEPRECIATION_GRACE_PERIOD;
    expect(depreciateFraction(maxAge)).toBe(DEPRECIATION_MIN);
    expect(depreciateFraction(maxAge + 500)).toBe(DEPRECIATION_MIN);
  });
});

describe('sellValue', () => {
  it('pays full value within the grace period', () => {
    expect(sellValue(180000, 100, 100)).toBe(180000);
    expect(sellValue(180000, 100, 100 + DEPRECIATION_GRACE_PERIOD)).toBe(180000);
  });

  it('pays less than full once past the grace period', () => {
    const value = sellValue(338000, 0, 30);
    expect(value).toBeLessThan(338000);
    expect(value).toBeGreaterThan(338000 * 0.9);
  });

  it('pays the minimum with no purchase record', () => {
    // The reference's DefaultDepreciation for the player's fleet.
    expect(sellValue(1000, null, 5000)).toBe(250);
  });

  it('pays the minimum once fully depreciated', () => {
    const maxAge = DEPRECIATION_MAX_AGE + DEPRECIATION_GRACE_PERIOD;
    expect(sellValue(1000, 0, maxAge)).toBe(250);
  });

  it('truncates toward zero like the reference int64', () => {
    // 0.25 × 999 = 249.75 → 249 (the reference returns int64).
    const maxAge = DEPRECIATION_MAX_AGE + DEPRECIATION_GRACE_PERIOD;
    expect(sellValue(999, 0, maxAge)).toBe(249);
  });
});