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
    // The reference's MaxAge() is the max-age gamerule plus the grace period
    // (Depreciation.cpp:47-50), so the taper at effective age 1 is
    // (MaxAge - 1) / MaxAge. This pins the reference's formula, not the
    // port's: it fails if the taper divides by the wrong max age.
    const maxAge = DEPRECIATION_MAX_AGE + DEPRECIATION_GRACE_PERIOD;
    const expected = DEPRECIATION_MIN + (1 - DEPRECIATION_MIN)
      * Math.pow(0.997, 1) * ((maxAge - 1) / maxAge);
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

  it('is strictly above the minimum for every age before max age', () => {
    // Fix seed (mutation survivor #5, 2026-12-07 run): the taper must not
    // reach the minimum early. The reference's linear term hits zero
    // exactly at MaxAge (Depreciation.cpp:373), so every age between the
    // grace period and max age is strictly above the minimum — REQ-0002.3.
    const maxAge = DEPRECIATION_MAX_AGE + DEPRECIATION_GRACE_PERIOD;
    for (let age = DEPRECIATION_GRACE_PERIOD + 1; age < maxAge; age++) {
      expect(depreciateFraction(age)).toBeGreaterThan(DEPRECIATION_MIN);
    }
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

  it('pays the minimum for an unrecorded item at any day', () => {
    // Fix seed (mutation survivor #19, 2026-12-07 run): the no-record
    // branch is not a saturation shortcut. The reference's player-side
    // default is the minimum at every age (DefaultDepreciation,
    // Depreciation.cpp:381-384) — an item bought 30 days ago without a
    // record is still unrecorded, not young. REQ-0002.5.
    expect(sellValue(1000, null, 30)).toBe(250);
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