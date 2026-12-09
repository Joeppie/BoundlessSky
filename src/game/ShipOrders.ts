// The ship orders — the player's AI command buttons (issue #26 / SPEC-0018):
// Destroy, Incapacitate and Board a targeted ship, flown by the ship's AI
// without manual input.
//
// The reference never auto-flies the player's ship in combat (issue #26's
// premise — the owner: "make my current ship behave like an AI"), but its AI
// carries every piece the orders need:
//   - AI.cpp:608-612 — the FIGHT command on the flagship's target: an attack
//     order, and a disabled target switches it to FINISH_OFF (keep firing at
//     what is already down — the Destroy order's semantics).
//   - AI.cpp:2054, :994, :1190 — the board order: MoveTo the target's position
//     and velocity (arrival radius 40, slow 0.8) with Command::BOARD set.
//   - AI.cpp:90-105 — CanBoard: the target in the same system, not destroyed,
//     targetable, and either disabled or (stranded and not an enemy).
//   - Ship.cpp:5648-5712 (StepTargeting) — the boarding approach: the gate is
//     distance < 50 and RELATIVE speed < 1; the docking maneuver keeps the
//     ship on the same side of the TARGET'S facing while turning it toward
//     parallel (the side-flip check cancels the turn at parallel), matches the
//     relative velocity at 0.1/step and closes the distance at 0.5/step;
//     boarding initiates at distance < 10 and relative speed < 1 when not
//     mid-turn.
//   - Ship.cpp:2424-2430 (Ship::Board, the friendly arm) — the repair:
//     hull = min(max(hull, minimumHull × 1.5), MaxHull), isDisabled = false.
//   - AI.cpp:64-77 — ShouldCancelAutopilot: the maneuver commands (and BOARD)
//     cancel the autopilot actions — the orders' cancel/mutual-exclusion rule.
//
// The pursuit steering reuses this port's traffic attack AI
// (src/game/TrafficCombat.ts — leadPoint, attackMoveInput, the facing-based
// fire gate): the traffic AI already fights, and the flagship's orders mirror
// it (issue #26).
//
// Labeled reductions (SPEC-0018's Deviations):
//   - CanBoard's "stranded" arm (NeedsFuel || NeedsEnergy, AI.cpp:90-93) has
//     no model — no fuel/energy model here (docs/LIMITS.md) — so the gate
//     reduces to "not destroyed and disabled". The same-system and
//     targetable arms are trivial here (traffic ships live in-system; no
//     cloaking model).
//   - The board approach's MoveTo reads the target's position only (a
//     stationary point): a boardable target is disabled, and a disabled ship
//     drifts to a stop (Traffic.ts), so the velocity lead adds nothing.
//   - The docking maneuver replaces the step's thrust commands; stepFlight
//     then integrates the matched velocity (the reference's DoMovement), so
//     the two movements compose as in the reference.
//   - The enemy boarding outcome is stubbed at initiation: boarding combat is
//     not modeled, and issue #31 sequences the parley/demand surface AFTER
//     this command lands (SPEC-0018's Deviations).

import { degreesToSteps, facingUnit, stepsToDegrees } from './FlightSim';
import type { FlightInput, FlightState, ShipPhysics } from './FlightSim';
import {
  AIM_TOLERANCE_DEG,
  RANGE_FACTOR,
  angleDelta,
  attackMoveInput,
  facingToward,
  leadPoint,
} from './TrafficCombat';

// The angle quantization the flight sim runs (FlightSim's ANGLE_STEPS —
// Angle.cpp:35): the dock step's turn delta lands on the same grid.
const ANGLE_STEPS = 0x10000;

// --- the order's shape ------------------------------------------------------

export type ShipOrderKind = 'destroy' | 'incapacitate' | 'board';

// The order's phase: 'attack' pursues and fires (destroy, incapacitate);
// 'hold' has ceased fire and stopped (incapacitate, once the target is
// disabled); 'close' flies to the target and 'lock' runs the docking maneuver
// (board).
export type ShipOrderPhase = 'attack' | 'hold' | 'close' | 'lock';

// The order's target as the order logic sees it — the flight view's
// TrafficShip satisfies this structurally.
export interface OrderTarget {
  state: FlightState;
  dead: boolean;
  disabled: boolean;
}

export interface ShipOrder {
  kind: ShipOrderKind;
  phase: ShipOrderPhase;
  target: OrderTarget;
}

// The phase an order engages at: an Incapacitate on an already-disabled
// target engages into the hold (the order's purpose is met — cease fire and
// stop); Board engages into the approach; Destroy always pursues (the
// finish-off arm: a disabled target is still fired on, AI.cpp:608-612).
export function initialOrderPhase(kind: ShipOrderKind, target: OrderTarget): ShipOrderPhase {
  if (kind === 'board') return 'close';
  if (kind === 'incapacitate' && target.disabled) return 'hold';
  return 'attack';
}

// --- the board gate (AI::CanBoard, AI.cpp:95-105) ----------------------------

// CanBoard reduced to what this build models: the target not destroyed and
// disabled (the header lists the arms with no model — same-system is trivial,
// no cloaking model, and the stranded arm has no fuel/energy model).
export function canBoardTarget(target: OrderTarget): boolean {
  return !target.dead && target.disabled;
}

// --- the attack orders' steering (Destroy / Incapacitate's attack phase) -----

export interface OrderAim {
  // The aim direction in degrees (the fleet-steering convention: 0 is up,
  // clockwise), at the target's lead point.
  aimDeg: number;
  // The distance to the target itself (the fire gate's reach band reads it).
  dist: number;
}

// The aim at the target's lead point — one intercept estimate, the same
// stand-in the traffic combat AI runs (TrafficCombat.leadPoint).
export function attackOrderAim(
  state: FlightState,
  target: OrderTarget,
  projectileSpeed: number,
): OrderAim {
  const view = {
    x: target.state.x,
    y: target.state.y,
    vx: target.state.vx,
    vy: target.state.vy,
  };
  const lead = leadPoint(state.x, state.y, view, projectileSpeed);
  return {
    aimDeg: facingToward(state.x, state.y, lead.x, lead.y),
    dist: Math.hypot(target.state.x - state.x, target.state.y - state.y),
  };
}

export interface OrderStep extends OrderAim {
  // The movement command for this step (AI::MoveToAttack's approach).
  input: FlightInput;
}

// One step of the attack orders' pursuit: turn toward the lead point, thrust
// when roughly facing it and far enough not to overshoot (the reference's
// MoveToAttack via TrafficCombat.attackMoveInput).
export function attackOrderStep(
  state: FlightState,
  physics: ShipPhysics,
  target: OrderTarget,
  projectileSpeed: number,
): OrderStep {
  const aim = attackOrderAim(state, target, projectileSpeed);
  const view = { x: target.state.x, y: target.state.y };
  return { ...aim, input: attackMoveInput(state, physics, view, aim.aimDeg) };
}

// The automatic fire gate (REQ-0018.2/.3) — the same facing-based stand-in
// the traffic combat AI's aimOk runs (TrafficCombat.ts's header): aimed inside
// the tolerance and the target inside the reach band (1.5× the weapon range).
export function orderFireGate(
  facingDeg: number,
  aimDeg: number,
  dist: number,
  maxRange: number,
): boolean {
  const aimErr = Math.abs(angleDelta(facingDeg, aimDeg));
  return aimErr <= AIM_TOLERANCE_DEG && dist <= maxRange * RANGE_FACTOR;
}

// --- the board approach (Ship.cpp:5648-5712) ---------------------------------

// The reference's boarding gates: the approach closes inside distance 50 at
// relative speed under 1 (Ship.cpp:5662), and boarding initiates inside
// distance 10 (Ship.cpp:5690). The approach leg's arrival gates are the
// reference's MoveTo(..., 40., .8) (AI.cpp:2054).
export const BOARD_CLOSE_DISTANCE = 50;
export const BOARD_CLOSE_REL_SPEED = 1;
export const BOARD_LOCK_DISTANCE = 10;
export const BOARD_APPROACH_RADIUS = 40;
export const BOARD_APPROACH_SLOW = 0.8;

export interface BoardGate {
  dist: number;
  // The RELATIVE speed (Ship.cpp:5660-5661 — dv.Length(), dv the target's
  // velocity minus ours), not the absolute one.
  relSpeed: number;
  // Ship.cpp:5662 — distance < 50 && relative speed < 1: the docking maneuver
  // takes over.
  closed: boolean;
}

export function boardGate(state: FlightState, target: FlightState): BoardGate {
  const dx = target.x - state.x;
  const dy = target.y - state.y;
  const dvx = target.vx - state.vx;
  const dvy = target.vy - state.vy;
  const dist = Math.hypot(dx, dy);
  const relSpeed = Math.hypot(dvx, dvy);
  return {
    dist,
    relSpeed,
    closed: dist < BOARD_CLOSE_DISTANCE && relSpeed < BOARD_CLOSE_REL_SPEED,
  };
}

export interface DockStep {
  // Ship.cpp:5690 — distance < 10 && relative speed < 1 && !turn: boarding
  // initiates. The distance/speed are the step's opening values (the
  // reference reads them before the nudge), and the turn is the side-flip-
  // checked lateral turn below.
  initiated: boolean;
  // The lateral turn command this step applied (0 = parallel / mid-turn
  // canceled / no turn capability).
  turned: number;
}

// Point::Unit's zero-vector guard (Point.cpp:324-345 — a zero vector's Unit()
// returns (1, 0)); the dock nudges read it at contact.
function unitOr(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  return len > 0 ? { x: x / len, y: y / len } : { x: 1, y: 0 };
}

// One step of the docking maneuver (Ship.cpp:5666-5698) — it mutates the
// state in place, the way the reference's StepTargeting does:
//   - the lateral turn keeps the ship on the same side of the TARGET'S facing
//     while rotating it toward parallel, and the side-flip check cancels the
//     turn once parallel is reached or would be crossed (Ship.cpp:5673-5680).
//     The reference's cross reads in its y-up frame (left = cross < 0); our
//     screen frame is y-down, so the side test inverts: left ⟺ cross > 0, and
//     the reference's +1 (CCW) is our −1.
//   - the velocity nudge matches the relative velocity at 0.1/step and the
//     position nudge closes the distance at 0.5/step (Ship.cpp:5681-5682).
// The step's thrust commands stand down (the view returns NO_INPUT around
// this call); stepFlight then integrates the matched velocity, as the
// reference's DoMovement does.
export function boardDockStep(
  state: FlightState,
  target: FlightState,
  turnRateDeg: number,
): DockStep {
  const dx = target.x - state.x;
  const dy = target.y - state.y;
  const distance = Math.hypot(dx, dy);
  const dvx = target.vx - state.vx;
  const dvy = target.vy - state.vy;
  const relSpeed = Math.hypot(dvx, dvy);

  // The lateral turn (Ship.cpp:5672-5680): the side of the target's facing we
  // are on decides the turn direction; a turn that would flip the side (or
  // cross parallel) cancels. A ship with no turn capability reads as aligned
  // (the reference's zero TurnRate never cancels its own turn — a quirk the
  // port does not carry; a turn-less ship cannot dock, and the gate would
  // stall the order).
  const targetFacing = facingUnit(target.facing);
  const ourFacing = facingUnit(state.facing);
  const cross = targetFacing.x * ourFacing.y - targetFacing.y * ourFacing.x;
  let turn = turnRateDeg > 0 ? (cross > 0 ? -1 : 1) : 0;
  if (turn !== 0 && turnRateDeg > 0) {
    const afterDeg = stepsToDegrees(state.facing) + turn * turnRateDeg;
    const after = facingUnit(degreesToSteps(afterDeg));
    const crossAfter = targetFacing.x * after.y - targetFacing.y * after.x;
    if ((cross > 0) !== (crossAfter > 0)) turn = 0;
  }
  if (turn !== 0) {
    // The same quantized turn delta stepFlight applies (Body.cpp:166-168).
    state.facing = (state.facing + degreesToSteps(turn * turnRateDeg)) % ANGLE_STEPS;
  }

  // The nudges (Ship.cpp:5681-5682).
  const dvUnit = unitOr(dvx, dvy);
  const dpUnit = unitOr(dx, dy);
  state.vx += dvUnit.x * 0.1;
  state.vy += dvUnit.y * 0.1;
  state.x += dpUnit.x * 0.5;
  state.y += dpUnit.y * 0.5;
  state.speed = Math.hypot(state.vx, state.vy);

  return {
    initiated: distance < BOARD_LOCK_DISTANCE && relSpeed < BOARD_CLOSE_REL_SPEED && turn === 0,
    turned: turn,
  };
}

// --- the friendly repair (Ship.cpp:2424-2430) --------------------------------

export interface RepairResult {
  // The hull after the repair formula.
  hull: number;
  // The reference's `helped` flag (Ship.cpp:2427 — the disabled latch, plus
  // the transfer arms that have no model here): true when the repair changed
  // something.
  helped: boolean;
}

// Ship::Board's friendly arm's hull repair: hull = min(max(hull,
// minimumHull × 1.5), MaxHull). The fuel/energy transfer arms
// (Ship.cpp:2431-2456) have no model — no fuel/energy model here
// (docs/LIMITS.md; SPEC-0018's Deviations).
export function repairFriendlyTarget(target: {
  hull: number;
  maxHull: number;
  minimumHull: number;
  disabled: boolean;
}): RepairResult {
  const hull = Math.min(Math.max(target.hull, target.minimumHull * 1.5), target.maxHull);
  return { hull, helped: target.disabled || hull > target.hull };
}

// --- the status readout (REQ-0018.9) ------------------------------------------

// The status line's text for the active order — the HUD register the rest of
// the readout uses ('coasting', 'landing…').
export function orderStatusText(order: ShipOrder, targetName: string): string {
  switch (order.kind) {
    case 'destroy':
      return `destroying ${targetName}…`;
    case 'incapacitate':
      return order.phase === 'hold'
        ? `holding — ${targetName} disabled`
        : `incapacitating ${targetName}…`;
    case 'board':
      return `boarding ${targetName}…`;
  }
}