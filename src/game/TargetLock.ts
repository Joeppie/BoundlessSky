// The target-lock assist — the fire-held range-keeping and the Approach
// action (issue #61 / SPEC-0027). The owner's ask: "when you press fire and
// have a target, I want the ship to automatically make choices/inputs that
// DO NOT disrupt the target lock. I.e. if target is in front and moving
// away, thrust so as to match it speed so the expectation is that roughly
// 1-1.5 seconds or so, you still will be in fire range. If not in fire
// range, then move to be in fire range again."
//
// The reference has no player-side counterpart — it never auto-flies the
// player's ship (issue #26's premise) — so this is an original mechanic
// (SPEC-0027's Deviations), built from the pieces the port already carries:
//   - the pursuit steering: TrafficCombat.ts (leadPoint, attackMoveInput,
//     turnToward) — the same reads the destroy order (SPEC-0018) and the
//     traffic AI run;
//   - the chase bound: the reference's short-range engage distance
//     (AI.cpp:1613-1618 — the 4000 band), repurposed as the assist's bound
//     (the owner's decision, issue #61);
//   - the hold-station margin rule: the owner's 1-1.5-second margin, as a
//     90-step projection at the reference's 60 steps per second. The hold
//     target is the raw weapon range — the owner's "fire range" — not the
//     reference's 1.5× target-selection extension (AI.cpp:3849-3850;
//     SPEC-0027's Deviations).
//
// The lock is the selected target — a ship or an asteroid (the owner: "this
// also goes for asteroids"), ship taking precedence; the view carries
// position and velocity so the lead estimate and the separation rate read
// the same fields the traffic AI reads. Asteroid minables orbit (their
// instance velocities read zero — the lead falls back to the current
// position, which is what a mining hold wants); regular asteroids carry
// their drift.
//
// Pure functions only — the flight view owns the engagement gates (fire
// held, no manual input, no order/autopilot) and the lock view's gone rules.

import { facingUnit, NO_INPUT, stepsToDegrees } from './FlightSim';
import type { FlightInput, FlightState, ShipPhysics } from './FlightSim';
import {
  attackMoveInput,
  facingToward,
  leadPoint,
  SHORT_RANGE_ENGAGE_DISTANCE,
  turnToward,
} from './TrafficCombat';

// The assist's chase bound: the reference's short-range engage distance
// (AI.cpp:1613-1618 — the code's 4000; the comment at :1613-1615 says 3000).
// Beyond it the fire assist does not close on its own — Approach (the
// explicit command) is the way in (the owner's decision, issue #61).
export const ASSIST_CHASE_LIMIT = SHORT_RANGE_ENGAGE_DISTANCE;

// The hold margin: the owner's "roughly 1-1.5 seconds or so, you still will
// be in fire range" — 1.5 s at the reference's 60 steps per second. The
// hold commands its thrust/reverse once the gap's projection crosses the
// band (or the floor) within this many steps.
export const ASSIST_MARGIN_STEPS = 90;

// The hold floor: the gap the hold backs off to keep, in world units —
// roughly nine ship radii (SHIP_RADIUS is 16 in the flight view). Combat
// personal space, not a collision model (ships do not collide here).
export const ASSIST_HOLD_FLOOR = 150;

// --- the lock view ----------------------------------------------------------

export type LockKind = 'ship' | 'asteroid';

// The lock as the assist logic sees it — the flight view's TrafficShip and
// AsteroidInstance satisfy it structurally. `gone` carries the view's own
// end rules (the ship destroyed or left the system; the minable depleted).
export interface TargetLockView {
  kind: LockKind;
  // World position and velocity (units per step — the flight sim's units).
  x: number;
  y: number;
  vx: number;
  vy: number;
  gone: boolean;
  // The display name (the ship's given name; the asteroid's own name).
  name: string;
}

// The lock's range state (REQ-0027.2): none (no lock), in range (inside the
// firing reach), out of range (outside the reach, within the chase bound)
// or out of reach (beyond the bound — the assist will not close on it).
export type LockRangeState = 'none' | 'in-range' | 'out-of-range' | 'out-of-reach';

export interface LockStatus {
  state: LockRangeState;
  // The distance to the lock in world units (0 with no lock).
  dist: number;
  // The firing reach (REQ-0027.2): the longest weapon range, 0 unarmed.
  reach: number;
}

// The firing reach — the longest installed weapon range. NOT the reference's
// 1.5× engagement band: that extension ("Extend the weapon range slightly to
// account for velocity differences", AI.cpp:3849-3850) is a target-SELECTION
// convention, not the distance at which shots reach — holding at 1.5× would
// park the ship outside its own guns' reach. The owner's ask is "you still
// will be in fire range" (SPEC-0027's Deviations). Unarmed (maxRange <= 0)
// reads a zero reach: every distance is out of range, and the fire assist
// does not engage (no guns to keep in range — the view gates it).
export function lockStatus(
  state: FlightState,
  lock: TargetLockView | null,
  maxRange: number,
): LockStatus {
  const reach = maxRange;
  if (!lock || lock.gone) return { state: 'none', dist: 0, reach };
  const dx = lock.x - state.x;
  const dy = lock.y - state.y;
  const dist = Math.hypot(dx, dy);
  let st: LockRangeState;
  if (dist <= reach) st = 'in-range';
  else if (dist <= ASSIST_CHASE_LIMIT) st = 'out-of-range';
  else st = 'out-of-reach';
  return { state: st, dist, reach };
}

// --- the steering -----------------------------------------------------------

// The aim at the lock's lead point, in degrees (the fleet-steering
// convention: 0 is up, clockwise) — one intercept estimate, the same
// stand-in the orders and the traffic AI run.
export function lockAimDeg(
  state: FlightState,
  lock: TargetLockView,
  projectileSpeed: number,
): number {
  const lead = leadPoint(state.x, state.y, lock, projectileSpeed);
  return facingToward(state.x, state.y, lead.x, lead.y);
}

// Close on the lock (REQ-0027.4): the pursuit steering the destroy order
// runs — turn toward the lead point, thrust when roughly facing and far
// enough not to overshoot (TrafficCombat.attackMoveInput, the reference's
// MoveToAttack, AI.cpp:3014-3044).
export function closeOnLock(
  state: FlightState,
  physics: ShipPhysics,
  lock: TargetLockView,
  projectileSpeed: number,
): FlightInput {
  return attackMoveInput(state, physics, { x: lock.x, y: lock.y }, lockAimDeg(state, lock, projectileSpeed));
}

// Hold station on the lock (REQ-0027.5): turn to keep the aim on the lead
// point, and let the margin rule decide the thrust —
//   - the gap growing (sep > 0): thrust while facing the lock when the gap
//     is projected to leave the reach within the margin (the owner's
//     "match it speed so ... you still will be in fire range");
//   - the gap shrinking (sep < 0): reverse — when facing the lock and the
//     hull has reverse thrusters — while the gap is projected to fall below
//     the floor within the margin; a hull without them coasts;
//   - matched velocities (sep = 0) or a comfortable gap: coast — momentum
//     carries the ship, drag rides thrust only (Ship.cpp DoMovement).
// `sep` is the gap's separation rate in units per step: the lock's velocity
// minus the ship's, read along the ship-to-lock direction — positive while
// the gap grows. `maxRange` is the firing reach (REQ-0027.2).
export function holdStationInput(
  state: FlightState,
  physics: ShipPhysics,
  lock: TargetLockView,
  maxRange: number,
  aimDeg: number,
): FlightInput {
  const dx = lock.x - state.x;
  const dy = lock.y - state.y;
  const dist = Math.hypot(dx, dy) || 1;
  const dirX = dx / dist;
  const dirY = dy / dist;
  // Angle::Unit() at the quantized facing (the reference's ship.Facing().Unit()).
  const facing = facingUnit(state.facing);
  const facingDot = facing.x * dirX + facing.y * dirY;
  const sep = (lock.vx - state.vx) * dirX + (lock.vy - state.vy) * dirY;
  const turn = turnToward(stepsToDegrees(state.facing), aimDeg);

  if (sep > 0 && facingDot >= 0 && maxRange - dist <= sep * ASSIST_MARGIN_STEPS) {
    // The gap leaves the reach within the margin — close it.
    return { thrust: true, reverse: false, stop: false, turn };
  }
  if (sep < 0 && facingDot >= 0 && dist - ASSIST_HOLD_FLOOR <= -sep * ASSIST_MARGIN_STEPS) {
    // The gap falls to the floor within the margin — back off (when the
    // hull can; otherwise there is no command that helps, and the turn
    // keeps the aim).
    if (physics.reverseThrust > 0 && physics.reverseAcceleration > 0) {
      return { thrust: false, reverse: true, stop: false, turn };
    }
  }
  return { thrust: false, reverse: false, stop: false, turn };
}

// --- the entry points -------------------------------------------------------

// One step of the fire assist (REQ-0027.3-6). The caller owns the engagement
// gates — fire held, a lock present, no manual input, no order/autopilot,
// weapons aboard — and reads this each step while they hold. The command:
//   - beyond the chase bound: nothing (the ship coasts; the readout shows
//     out of reach — Approach is the way in, REQ-0027.6);
//   - outside the firing reach, within the bound: close on the lead point
//     (REQ-0027.4);
//   - inside the reach: hold station (REQ-0027.5).
export function targetLockAssistInput(
  state: FlightState,
  physics: ShipPhysics,
  lock: TargetLockView,
  maxRange: number,
  projectileSpeed: number,
): FlightInput {
  const dx = lock.x - state.x;
  const dy = lock.y - state.y;
  const dist = Math.hypot(dx, dy);
  if (dist > ASSIST_CHASE_LIMIT) return { ...NO_INPUT };
  if (dist > maxRange) return closeOnLock(state, physics, lock, projectileSpeed);
  return holdStationInput(state, physics, lock, maxRange, lockAimDeg(state, lock, projectileSpeed));
}

// One step of the Approach autopilot (REQ-0027.8): the same close-then-hold,
// without the chase bound — Approach is the explicit command for the far
// case the assist will not fly on its own. Unarmed (a zero reach) reads as
// always closing: attackMoveInput carries the ship to the lock and coasts
// there (no reach to hold).
export function approachLockInput(
  state: FlightState,
  physics: ShipPhysics,
  lock: TargetLockView,
  maxRange: number,
  projectileSpeed: number,
): FlightInput {
  const dx = lock.x - state.x;
  const dy = lock.y - state.y;
  const dist = Math.hypot(dx, dy);
  if (dist > maxRange) return closeOnLock(state, physics, lock, projectileSpeed);
  return holdStationInput(state, physics, lock, maxRange, lockAimDeg(state, lock, projectileSpeed));
}