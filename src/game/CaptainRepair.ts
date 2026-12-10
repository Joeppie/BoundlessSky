// The captain's self-repair while disabled — issue #33 / SPEC-0023.
//
// The owner's requirement (issue #33, 2026-12-08): "if we get disabled, I
// want it to be possible to self-repair the ship ... which can slowly repair
// hull." The reference has no self-repair while disabled for ordinary ships:
// the passive repair path (the "hull repair rate" attribute,
// ShipAttributeCache.cpp:106-122) is gated behind !isDisabled (Ship.cpp:4983),
// and the reference's own disabled self-repair (Ship.cpp:5070-5085 — "Let the
// ship repair itself when disabled if it has the appropriate attribute") is
// attribute-gated to the Avgi windjammer hulls (the "disabled recovery time"
// 720 frames, windjammers.txt:172/:329), costs energy/fuel, and applies the
// clamp at the counter's expiry rather than spreading it over steps.
//
// This module generalises that precedent to the player's ship: the same
// repair-to-undisable clamp, no attribute gate, no resource cost (this build
// models no fuel/energy/repair resources — docs/LIMITS.md), and the repair
// spread over engine steps at a fixed slow rate (the owner's "slowly").
//
// Labeled deviations (SPEC-0023's Deviations):
//   - The rate is a fixed 2 hull points per second — the issue's tuning
//     question, flagged for the owner. Slower than any "hull repair rate" the
//     served data states (the smallest positive one: 0.1 per frame, korath
//     outfits.txt:141). No crew scaling (no crew model — issue #32) and no
//     fuel/credit cost (no resource model).
//   - The reference's disabled recovery counts to a limit and then repairs
//     instantly at the clamp; here the hull rises step by step toward the
//     same target.

import { repairFriendlyTarget } from './ShipOrders';

// The repair rate: fixed and slow — 2 hull points per second (SPEC-0023's
// REQ-0023.4, flagged for the owner's tuning).
export const CAPTAIN_REPAIR_RATE_PER_SECOND = 2;
// The per-step repair: the rate over the engine's 60 steps per second.
export const CAPTAIN_REPAIR_PER_STEP = CAPTAIN_REPAIR_RATE_PER_SECOND / 60;

// One step of the captain's self-repair.
export interface CaptainRepairResult {
  // The hull after the step's repair.
  hull: number;
  // The hull points repaired this step.
  repaired: number;
  // Whether the hull reached the repair target — the view clears the
  // disabled state on it and control returns (SPEC-0023's REQ-0023.5).
  cleared: boolean;
}

// One engine step of the captain's self-repair while the ship is disabled.
// The view gates this on the disabled latch and the game-over flow, so the
// hull reads as a live, non-negative value.
//
// The target is the reference's repair-to-undisable clamp — min(max(hull,
// minimumHull × 1.5), maxHull) (Ship.cpp:2424-2430's board arm and
// Ship.cpp:5082-5083's recovery arm) — read through the same port the
// friendly board repair uses (ShipOrders.ts's repairFriendlyTarget), so the
// formula lives once. The hull rises by the per-step repair toward it and
// stops exactly at it; reaching it clears the disabled state.
export function stepCaptainRepair(
  hull: number,
  maxHull: number,
  minimumHull: number,
): CaptainRepairResult {
  const target = repairFriendlyTarget({ hull, maxHull, minimumHull, disabled: true }).hull;
  // At or above the target: nothing to repair — the disabled state clears.
  if (hull >= target) return { hull, repaired: 0, cleared: true };
  const next = Math.min(target, hull + CAPTAIN_REPAIR_PER_STEP);
  return { hull: next, repaired: next - hull, cleared: next >= target };
}