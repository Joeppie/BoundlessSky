// The target-lock assist — the fire-held range-keeping and the Approach
// action (issue #61 / SPEC-0025). The owner's ask: "when you press fire and
// have a target, I want the ship to automatically make choices/inputs that
// DO NOT disrupt the target lock. I.e. if target is in front and moving
// away, thrust so as to match it speed so the expectation is that roughly
// 1-1.5 seconds or so, you still will be in fire range. If not in fire
// range, then move to be in fire range again."
//
// The reference has no player-side counterpart — it never auto-flies the
// player's ship (issue #26's premise) — so this is an original mechanic
// (SPEC-0025's Deviations), built from the pieces the port already carries:
//   - the reach band and the pursuit steering: TrafficCombat.ts
//     (RANGE_FACTOR, leadPoint, attackMoveInput, turnToward) — the same
//     reads the destroy order (SPEC-0018) and the traffic AI run;
//   - the chase bound: the reference's short-range engage distance
//     (AI.cpp:1613-1618 — the 4000 band), repurposed as the assist's bound
//     (the owner's decision, issue #61);
//   - the hold-station margin rule: the owner's 1-1.5-second margin, as a
//     90-step projection at the reference's 60 steps per second.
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
  RANGE_FACTOR,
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

// The lock's range state (REQ-0025.2): none (no lock), in range (inside the
// band), out of range (outside the band, within the chase bound) or out of
// reach (beyond the bound — the assist will not close on it).
export type LockRangeState = 'none' | 'in-range' | 'out-of-range' | 'out-of-reach';

export interface LockStatus {
  state: LockRangeState;
  // The distance to the lock in world units (0 with no lock).
  dist: number;
  // The reach band (REQ-0025.2): 1.5× the longest weapon range, 0 unarmed.
  band: number;
}

// The reach band — the reference's engagement band (RANGE_FACTOR × the
// weapon range), the same band the orders' fire gate and the traffic AI
// read. Unarmed (maxRange <= 0) reads a zero band: every distance is out
// of range, and the fire assist does not engage (no guns to keep in
// battery — the view gates it).
export function lockBand(maxRange: number): number {
  return maxRange > 0 ? maxRange * RANGE_FACTOR : 0;
}

// The lock's range state at the ship's position (REQ-0025.2, REQ-0025.6).
export function lockStatus(
  state: FlightState,
  lock: TargetLockView | null,
  maxRange: number,
): LockStatus {
  const band = lockBand(maxRange);
  if (!lock || lock.gone) return { state: 'none', dist: 0, band };
  const dx = lock.x - state.x;
  const dy = lock.y - state.y;
  const dist = Math.hypot(dx, dy);
  let st: LockRangeState;
  if (dist <= band) st = 'in-range';
  else if (dist <= ASSIST_CHASE_LIMIT) st = 'out-of-range';
  else st = 'out-of-reach';
  return { state: st, dist, band };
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

// Close on the lock (REQ-0025.4): the pursuit steering the destroy order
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

// Hold station on the lock (REQ-0025.5): turn to keep the aim on the lead
// point, and let the margin rule decide the thrust —
//   - the gap growing (sep > 0): thrust while facing the lock when the gap
//     is projected to leave the band within the margin (the owner's
//     "match it speed so ... you still will be in fire range");
//   - the gap shrinking (sep < 0): reverse — when facing the lock and the
//     hull has reverse thrusters — while the gap is projected to fall below
//     the floor within the margin; a hull without them coasts;
//   - matched velocities (sep = 0) or a comfortable gap: coast — momentum
//     carries the ship, drag rides thrust only (Ship.cpp DoMovement).
// `sep` is the gap's separation rate in units per step: the lock's velocity
// minus the ship's, read along the ship-to-lock direction — positive while
// the gap grows.
export function holdStationInput(
  state: FlightState,
  physics: ShipPhysics,
  lock: TargetLockView,
  band: number,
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

  if (sep > 0 && facingDot >= 0 && band - dist <= sep * ASSIST_MARGIN_STEPS) {
    // The gap leaves the band within the margin — close it.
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

// One step of the fire assist (REQ-0025.3-6). The caller owns the engagement
// gates — fire held, a lock present, no manual input, no order/autopilot,
// weapons aboard — and reads this each step while they hold. The command:
//   - beyond the chase bound: nothing (the ship coasts; the readout shows
//     out of reach — Approach is the way in, REQ-0025.6);
//   - outside the band, within the bound: close on the lead point
//     (REQ-0025.4);
//   - inside the band: hold station (REQ-0025.5).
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
  const band = lockBand(maxRange);
  if (dist > band) return closeOnLock(state, physics, lock, projectileSpeed);
  return holdStationInput(state, physics, lock, band, lockAimDeg(state, lock, projectileSpeed));
}

// One step of the Approach autopilot (REQ-0025.8): the same close-then-hold,
// without the chase bound — Approach is the explicit command for the far
// case the assist will not fly on its own. Unarmed (a zero band) reads as
// always closing: attackMoveInput carries the ship to the lock and coasts
// there (no band to hold).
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
  const band = lockBand(maxRange);
  if (dist > band) return closeOnLock(state, physics, lock, projectileSpeed);
  return holdStationInput(state, physics, lock, band, lockAimDeg(state, lock, projectileSpeed));
}