import { describe, expect, it } from 'vitest';
import {
  CAPTAIN_REPAIR_PER_STEP,
  CAPTAIN_REPAIR_RATE_PER_SECOND,
  stepCaptainRepair,
  type CaptainRepairResult,
} from './CaptainRepair';
import { repairFriendlyTarget } from './ShipOrders';

// The captain's self-repair while disabled (issue #33 / SPEC-0023). The
// reference's pieces: the repair-to-undisable clamp min(max(hull,
// minimumHull × 1.5), maxHull) (Ship.cpp:2424-2430's board arm and
// Ship.cpp:5082-5083's disabled-recovery arm — the formula
// repairFriendlyTarget ports), read through the same port here so the
// formula lives once. The rate is the flagged fixed value (SPEC-0023's
// REQ-0023.4): 2 hull points per second, 1/30 per engine step.

describe('the rate (REQ-0023.4)', () => {
  it('is a fixed 2 hull points per second', () => {
    expect(CAPTAIN_REPAIR_RATE_PER_SECOND).toBe(2);
  });

  it('spreads the rate over the engine\'s 60 steps per second', () => {
    // The per-step repair is the rate over 60 — the arithmetic mutant
    // (× instead of /) cannot pass this pin.
    expect(CAPTAIN_REPAIR_PER_STEP).toBe(2 / 60);
  });
});

describe('stepCaptainRepair (REQ-0023.4, REQ-0023.5)', () => {
  // The clamp's shape for these reads: minimumHull 100 → the target is
  // min(150, maxHull); maxHull 600 keeps the 1.5× arm in play.
  const maxHull = 600;
  const minimumHull = 100;
  const target = 150;

  it('raises the hull by the per-step repair toward the target', () => {
    const hull = 100;
    const result: CaptainRepairResult = stepCaptainRepair(hull, maxHull, minimumHull);
    expect(result.hull).toBe(hull + CAPTAIN_REPAIR_PER_STEP);
    expect(result.repaired).toBeCloseTo(CAPTAIN_REPAIR_PER_STEP, 12);
    expect(result.cleared).toBe(false);
  });

  it('stops exactly at the target and clears on the step that reaches it', () => {
    // One step short of the target: the step lands exactly on it.
    const hull = target - CAPTAIN_REPAIR_PER_STEP / 2;
    const result = stepCaptainRepair(hull, maxHull, minimumHull);
    expect(result.hull).toBe(target);
    expect(result.repaired).toBeCloseTo(CAPTAIN_REPAIR_PER_STEP / 2, 12);
    expect(result.cleared).toBe(true);
  });

  it('clears with nothing repaired at the target', () => {
    // The boundary: hull === target reports cleared (the strict > mutant
    // cannot pass this pin).
    const result = stepCaptainRepair(target, maxHull, minimumHull);
    expect(result.hull).toBe(target);
    expect(result.repaired).toBe(0);
    expect(result.cleared).toBe(true);
  });

  it('above the target the hull stands and nothing is repaired', () => {
    // The repaired state (and any overshoot): the early return keeps the
    // hull — without it the clamp would pull the hull down to the target.
    const result = stepCaptainRepair(400, maxHull, minimumHull);
    expect(result.hull).toBe(400);
    expect(result.repaired).toBe(0);
    expect(result.cleared).toBe(true);
  });

  it('the target takes the maxHull bound when 1.5 × minimumHull exceeds it', () => {
    // minimumHull 120 → 1.5 × 120 = 180 over a maxHull of 150: the clamp
    // reads maxHull (the served data states threshold percentages up to
    // 0.9 — kahet missions.txt:2886 — so the bound is reachable).
    const hull = 100;
    const result = stepCaptainRepair(hull, 150, 120);
    expect(result.hull).toBeCloseTo(hull + CAPTAIN_REPAIR_PER_STEP, 12);
    expect(result.cleared).toBe(false);
    // The walk ends at maxHull, not at 180.
    let steps = 0;
    let current = result.hull;
    let cleared = result.cleared;
    while (!cleared && steps < 10_000) {
      const step = stepCaptainRepair(current, 150, 120);
      current = step.hull;
      cleared = step.cleared;
      steps += 1;
    }
    expect(cleared).toBe(true);
    expect(current).toBe(150);
    expect(steps).toBeLessThanOrEqual(Math.ceil((150 - hull) / CAPTAIN_REPAIR_PER_STEP) + 1);
  });

  it('the target is the friendly board clamp for every hull reading', () => {
    // The module reads the clamp through repairFriendlyTarget — the same
    // formula the friendly board repair ports (Ship.cpp:2424-2430). The
    // step clears exactly when the hull reaches that clamp.
    for (const hull of [0, 50, 99, 100, 149.5, 150, 200, 599, 600]) {
      const clamped = repairFriendlyTarget({ hull, maxHull, minimumHull, disabled: true }).hull;
      const result = stepCaptainRepair(hull, maxHull, minimumHull);
      expect(result.cleared, `hull ${hull}`).toBe(hull >= clamped);
    }
  });

  it('the full disabled → recovered walk of the served starter hull', () => {
    // The starter's numbers (TrafficDisabled.test.ts pins the threshold):
    // minimumHull 244 over a 600-hull — the ship latches disabled at hull
    // 243 and the captain repairs it to the clamp's 366.
    const minimum = 244;
    const clampTarget = Math.min(minimum * 1.5, maxHull);
    let hull = minimum - 1;
    let steps = 0;
    let cleared = false;
    while (!cleared && steps < 4000) {
      const result = stepCaptainRepair(hull, maxHull, minimum);
      hull = result.hull;
      cleared = result.cleared;
      steps += 1;
      // No premature clear: every un-cleared step sits below the target.
      if (!cleared) expect(hull).toBeLessThan(clampTarget);
    }
    expect(cleared).toBe(true);
    // The clamp lands the hull exactly on the target.
    expect(hull).toBe(clampTarget);
    // The rate arithmetic: the band (123 points) at 1/30 per step is 3690
    // steps — float accumulation can shift the landing by one step, no
    // rate mutant (×2, /2, ×60) stays inside the window.
    expect(steps).toBeGreaterThanOrEqual(3690);
    expect(steps).toBeLessThanOrEqual(3691);
  });
});