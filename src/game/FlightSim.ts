// The flight model — the reference's movement, autopilot and jump logic,
// reverse-engineered from:
//   endless-sky/source/Ship.cpp  (DoMovement, DragForce, Drag, TurnRate,
//     Acceleration, MaxVelocity, CanLand, DoInitializeMovement,
//     DoHyperspaceLogic, IsReadyToJump)
//   endless-sky/source/AI.cpp    (MoveTo, StoppingPoint, TurnToward, Stop,
//     PrepareForHyperspace, VELOCITY_ZERO, SAFETY_OFFSET)
//   endless-sky/source/Angle.cpp (the clock orientation: 0 = up, clockwise
//     positive, y down — Unit() = (sin a, -cos a))
//   endless-sky/source/main.cpp  (the game loop is locked to 60 FPS, so one
//     engine step = 1/60 second and velocity is units per step)
//
// The movement derivation follows the reference exactly:
//   - One engine step per 1/60 second. Position integrates per step:
//       position += velocity            velocity is units per step
//   - InertialMass = Mass / inertiaReduction (Ship::InertialMass).
//   - Turning applies before thrust, at turn / InertialMass * turnMult
//     (Ship::TurnRate).
//   - Thrust accelerates along the facing at
//     thrust / InertialMass * accelerationMult (Ship::Acceleration); reverse
//     thrust accelerates backwards at reverseThrust / InertialMass *
//     accelerationMult (Ship::ReverseAcceleration).
//   - Drag applies ONLY while thrusting/reversing (Ship::DoMovement):
//       dragAcceleration = acceleration − velocity × dragForce × accelerationMult
//     dragForce = (drag / dragReduction) / InertialMass, clamped to 1. The net
//     acceleration is scaled by 0.5 × (1 + dot(thrust̂, draĝ)) so drag cannot
//     push the ship into a direction it did not aim for.
//   - Coasting applies NO drag — the ship keeps its momentum forever.
//   - The STOP fudge (full stop along the facing direction) applies when a
//     STOP command is active and the net acceleration is opposite the
//     velocity's normal component and large enough.
//   - FORWARD and BACK commanded together cancel (thrustCommand = FORWARD −
//     BACK, Ship.cpp:5573) — no thrust and no drag.
//
// Facing is the reference's angle representation (Angle.h:74-78): an int32 in
// [0, 65536) angle steps, 65536 steps per circle, 0 = up, clockwise positive.
// Every turn delta is rounded to whole steps with llround (Body.cpp:166-168 →
// Angle.cpp:79-86), wrapping is a bit mask (Angle.cpp:107-112), and unit
// vectors are the reference's lookup table at the quantized angle
// (Angle.cpp:38-54, 156-159). Lengths follow Point::Length = sqrt(x²+y²)
// (Point.cpp:298-311), not Math.hypot — the A/B in docs/PARITY-INVENTORY.md
// #10 measured the ulp difference and the bias the int32 quantization adds.
//
// Not modeled (documented in docs/LIMITS.md): energy/heat/fuel gating
// (NeedsEnergy drift-stop, thrust costs), afterburner thrust, crew scaling of
// acceleration/turn (CrewAcceleration/CrewTurnRate — a healthy player ship is
// fully crewed, so the ratios are 1), and jump fuel cost (IsReadyToJump's
// fuel check).

import type { Ship } from './Ship.ts';
import type { System } from './System.ts';

// --- units ────────────────────────────────────────────────────────────────

// The reference's TO_RAD / TO_DEG (pi.h) — used for the rate conversions
// that are not angle-step arithmetic (AI.cpp PrepareForHyperspace).
const DEG_TO_RAD = Math.PI / 180;
const TO_DEG = 180 / Math.PI;
// The reference's thresholds (AI.cpp): a ship at or below this speed counts
// as stopped, and the departure-point approach keeps this much extra room.
const VELOCITY_ZERO = 0.001;
const SAFETY_OFFSET = 1.0;

// --- the reference's angle representation ────────────────────────────────
// Facing is an int32 in [0, 65536) "angle steps" (Angle.h:74-78): 65536 steps
// per circle, clock orientation (0 = up, increasing clockwise), so wrapping
// is a bit mask (Angle.cpp:107-112) and unit vectors are a table lookup.

const ANGLE_STEPS = 0x10000;
const ANGLE_MASK = ANGLE_STEPS - 1;
// Angle.cpp:35 — DEG_TO_STEP = STEPS / 360.
const DEG_TO_STEP = ANGLE_STEPS / 360;
// Angle.cpp:36 — STEP_TO_RAD = PI / (STEPS / 2).
const STEP_TO_RAD = Math.PI / (ANGLE_STEPS / 2);

// C's llround (used at Angle.cpp:80): round to nearest, halves away from
// zero. JS Math.round rounds halves toward +Infinity — the same for positive
// halves, but it differs for negative ones (Math.round(-0.5) is -0, while
// llround(-0.5) is -1) — so negate-and-restore below zero.
export function llround(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

// Angle(double) (Angle.cpp:79-86): llround(degrees × DEG_TO_STEP), masked
// into [0, 65536).
export function degreesToSteps(degrees: number): number {
  return llround(degrees * DEG_TO_STEP) & ANGLE_MASK;
}

// Angle::Degrees() (Angle.cpp:164-170): back to degrees, in [-180, 180).
export function stepsToDegrees(facingSteps: number): number {
  const steps = facingSteps & ANGLE_MASK;
  return steps / DEG_TO_STEP - 360. * (steps >= ANGLE_STEPS / 2 ? 1 : 0);
}

// The reference's unit-vector table (Angle.cpp:38-54, 156-159): one entry per
// angle step, built once with the same formula InitUnitCache uses —
// (sin(i × 2π/65536), -cos(i × 2π/65536)), screen coordinates (positive y
// down), clock orientation — so every read returns the same bit-for-bit
// doubles the reference's table holds, and no facing read re-evaluates a
// trig function. Built lazily on first read to keep module import cheap.
let unitCache: { x: Float64Array; y: Float64Array } | null = null;

function buildUnitCache(): { x: Float64Array; y: Float64Array } {
  const x = new Float64Array(ANGLE_STEPS);
  const y = new Float64Array(ANGLE_STEPS);
  for (let i = 0; i < ANGLE_STEPS; i += 1) {
    const radians = i * STEP_TO_RAD;
    x[i] = Math.sin(radians);
    y[i] = -Math.cos(radians);
  }
  unitCache = { x, y };
  return unitCache;
}

// Angle::Unit() (Angle.cpp:156-159) — the lookup at the quantized angle.
// Clock orientation, 0 degrees = up (0, -1), increasing clockwise.
export function facingUnit(facingSteps: number): { x: number; y: number } {
  const cache = unitCache ?? buildUnitCache();
  const i = facingSteps & ANGLE_MASK;
  return { x: cache.x[i], y: cache.y[i] };
}

// The reference's Angle(Point) (Angle.cpp:91-94): TO_DEG × atan2(x, -y), put
// through the quantizing Angle(double) constructor.
export function angleToSteps(point: { x: number; y: number }): number {
  return degreesToSteps(TO_DEG * Math.atan2(point.x, -point.y));
}

// The reference's Angle(Point) in raw degrees (Angle.cpp:92) — the
// unquantized direction, for callers that want it.
export function angleOf(point: { x: number; y: number }): number {
  return TO_DEG * Math.atan2(point.x, -point.y);
}

// Point::Length (Point.cpp:298-311): sqrt(x² + y²) — all three compiled
// paths (SSE3 hadd, SSE2, scalar) reduce to the same multiply-add-square-root,
// so this is the bit-for-bit formula. Math.hypot differs by ulps; the A/B in
// docs/PARITY-INVENTORY.md #10 measured the difference and collapsed it by
// using this formula on both sides.
export function length(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

// --- config ────────────────────────────────────────────────────────────────

// The movement inputs, derived from the ship's aggregated attributes
// (ShipInfo.physicsInputs) the way the reference's ShipAttributeCache derives
// them (ship/ShipAttributeCache.cpp: drag, thrust, turn and the
// 1 + reduction/multiplier values).
export interface PhysicsInputs {
  // Mass with no cargo (the reference's Mass() without carried cargo).
  emptyMass: number;
  // The cargo term of Mass() (Ship.cpp:3726-3730: carriedMass +
  // cargo.Used() + attributes.Mass()): the ship's hold contents weigh on the
  // flight physics — the flagship's mission cargo, placed at accept. Default
  // 0 (an empty hold — the NPC ships and the displays).
  cargoMass?: number;
  // Aggregated "drag" (ship attributes + installed outfits).
  drag: number;
  // Aggregated "thrust", "reverse thrust" and "turn".
  thrust: number;
  reverseThrust: number;
  turn: number;
  // 1 + the summed "acceleration multiplier" / "turn multiplier" /
  // "inertia reduction" / "drag reduction" attributes.
  accelerationMult: number;
  turnMult: number;
  inertiaReduction: number;
  dragReduction: number;
}

export interface ShipPhysics {
  // Inertial mass — Mass / inertiaReduction (Ship::InertialMass).
  mass: number;
  // accelerationMult from the reference's outfit model.
  accelerationMult: number;
  // Total installed thrust / reverse thrust / turn (aggregated).
  thrust: number;
  reverseThrust: number;
  turn: number;
  // Aggregated drag attribute (before the drag reduction).
  drag: number;
  // (drag / dragReduction) / inertialMass, clamped to 1 (Ship::DragForce).
  dragForce: number;
  // thrust / InertialMass × accelerationMult — units per step² (Ship::Acceleration).
  acceleration: number;
  // reverseThrust / InertialMass × accelerationMult (Ship::ReverseAcceleration).
  reverseAcceleration: number;
  // turn / InertialMass × turnMult — degrees per step (Ship::TurnRate).
  turnRate: number;
  // thrust / Drag() where Drag() = min(drag/dragReduction, InertialMass)
  // (Ship::MaxVelocity, no afterburner).
  maxVelocity: number;
  // reverseThrust / Drag() (Ship::MaxReverseVelocity).
  maxReverseVelocity: number;
}

// Derived from the aggregated ship data the same way the reference derives
// them (Ship::InertialMass, DragForce, Drag, Acceleration, TurnRate,
// MaxVelocity, ReverseAcceleration, MaxReverseVelocity).
export function makeShipPhysics(inputs: PhysicsInputs): ShipPhysics {
  // The reference divides the mass by the inertia reduction without a guard;
  // keep both denominators positive so a malformed outfit cannot produce a
  // NaN physics model. The numerator is Mass() (Ship.cpp:3726-3729): the
  // empty mass plus the cargo term — InertialMass() divides that by the
  // inertia reduction (Ship.cpp:3734-3737).
  const mass = Math.max(inputs.emptyMass + (inputs.cargoMass ?? 0), 1) / Math.max(inputs.inertiaReduction, 0.01);
  const drag = inputs.drag / Math.max(inputs.dragReduction, 0.01);
  // Ship::Drag(): the drag can be no greater than the (inertial) mass.
  const effectiveDrag = drag >= mass ? mass : drag;
  // Ship::DragForce(): drag / mass, up to a value of 1.
  const dragForce = drag >= mass ? 1 : drag / mass;
  // Ship::Acceleration(): thrust / InertialMass × accelerationMult. (The
  // reference falls back to the afterburner thrust when thrust is 0; no
  // afterburner is modeled here.)
  const acceleration = (inputs.thrust / mass) * inputs.accelerationMult;
  // Ship::ReverseAcceleration().
  const reverseAcceleration = (inputs.reverseThrust / mass) * inputs.accelerationMult;
  // Ship::TurnRate(): turn / InertialMass × turnMult.
  const turnRate = (inputs.turn / mass) * inputs.turnMult;
  // Ship::MaxVelocity(): thrust / Drag().
  const maxVelocity = effectiveDrag > 0 && inputs.thrust > 0 ? inputs.thrust / effectiveDrag : 0;
  // Ship::MaxReverseVelocity().
  const maxReverseVelocity = effectiveDrag > 0 && inputs.reverseThrust > 0
    ? inputs.reverseThrust / effectiveDrag
    : 0;
  return {
    mass,
    accelerationMult: inputs.accelerationMult,
    thrust: inputs.thrust,
    reverseThrust: inputs.reverseThrust,
    turn: inputs.turn,
    drag: inputs.drag,
    dragForce,
    acceleration,
    reverseAcceleration,
    turnRate,
    maxVelocity,
    maxReverseVelocity,
  };
}

// --- state ─────────────────────────────────────────────────────────────────

export interface FlightState {
  // Position in world units (the same plane as the star and planets).
  x: number;
  y: number;
  // Velocity in units per step (60 steps per second).
  vx: number;
  vy: number;
  // Facing in the reference's angle steps (Angle.h:74-78): an integer in
  // [0, 65536), 65536 steps per circle, 0 = up, clockwise positive. Convert
  // with stepsToDegrees / degreesToSteps at the degree boundary.
  facing: number;
  // Speed in units per step (kept in sync with vx/vy).
  speed: number;
}

export function createFlightState(x: number, y: number, facingDeg: number): FlightState {
  // The reference constructs an Angle from degrees through the quantizing
  // constructor (Angle.cpp:79-86) — the same rounding applies here.
  return { x, y, vx: 0, vy: 0, facing: degreesToSteps(facingDeg), speed: 0 };
}

export function speedOf(state: FlightState): number {
  // velocity.Length() — Point.cpp:298-311.
  return length(state.vx, state.vy);
}

// --- input ─────────────────────────────────────────────────────────────────

export interface FlightInput {
  thrust: boolean;
  reverse: boolean;
  stop: boolean;
  // -1 (left) .. +1 (right), fractional (the reference allows fractional).
  turn: number;
}

export const NO_INPUT: FlightInput = { thrust: false, reverse: false, stop: false, turn: 0 };

// One engine step (1/60 second). Mutates state in place — a port of the
// reference's Ship::DoMovement plus the position integration in Ship::Update.
export function stepFlight(state: FlightState, input: FlightInput, physics: ShipPhysics): FlightState {
  // Turning — applied before thrust, at the ship's turn rate. Body::Turn
  // (Body.cpp:166-168) does `angle += amount`: the implicit Angle(double)
  // conversion rounds the delta to whole angle steps — llround(delta ×
  // 65536/360) (Angle.cpp:79-86) — and Angle::operator+= adds and re-masks
  // (Angle.cpp:107-112). (Masking the sum once is equivalent to the
  // reference's mask-in-constructor-plus-mask-in-+= : both are mod 2^16.)
  const turnCmd = Math.max(-1, Math.min(1, input.turn));
  if (turnCmd !== 0 && physics.turnRate > 0) {
    const deltaSteps = llround(turnCmd * physics.turnRate * DEG_TO_STEP);
    state.facing = (state.facing + deltaSteps) & ANGLE_MASK;
  }

  // The unit vector at the quantized angle — Angle::Unit() (Angle.cpp:
  // 156-159) — the table the thrust and drag code reads (Ship.cpp:5591,
  // 5621, 5626-5638).
  const u = facingUnit(state.facing);

  // Ship.cpp:5573: thrustCommand = Has(FORWARD) − Has(BACK) — commanding
  // both cancels out (our booleans allow W+S; the reference's command bits
  // do too): no thrust, and no drag either, since nothing accelerates.
  const thrustCommand = (input.thrust ? 1 : 0) - (input.reverse ? 1 : 0);
  let ax = 0;
  let ay = 0;
  if (thrustCommand !== 0) {
    // Ship.cpp:5583-5592: a reverse command without a reverse thruster is
    // ignored (thrust stays 0 — the ship does not even slow under drag for
    // it). The acceleration is the unit at the quantized angle ×
    // thrustCommand × (Acceleration | ReverseAcceleration) (Ship.cpp:5591).
    const isThrusting = thrustCommand > 0;
    const thrustAttr = isThrusting ? physics.thrust : physics.reverseThrust;
    if (thrustAttr !== 0) {
      const accel = isThrusting ? physics.acceleration : physics.reverseAcceleration;
      ax = u.x * thrustCommand * accel;
      ay = u.y * thrustCommand * accel;
    }
  }

  const hasAcc = ax !== 0 || ay !== 0;
  if (hasAcc) {
    // dragAcceleration = acceleration − velocity × dragForce × accelerationMult
    // (Ship.cpp:5615).
    let dvx = ax - state.vx * physics.dragForce * physics.accelerationMult;
    let dvy = ay - state.vy * physics.dragForce * physics.accelerationMult;
    const dvxMag = length(dvx, dvy);
    if (dvxMag > 0) {
      // Scale by 0.5 × (1 + dot(thrust̂, draĝ)) so the drag cannot push the
      // ship into a direction it did not aim for (Ship.cpp:5621). A zero
      // direction vector's Unit() returns (1, 0) (Point.cpp:324-345).
      const accMag = length(ax, ay);
      const accUnitX = accMag > 0 ? ax / accMag : 1;
      const accUnitY = accMag > 0 ? ay / accMag : 0;
      const dUnitX = dvx / dvxMag;
      const dUnitY = dvy / dvxMag;
      const fudge = 0.5 * (accUnitX * dUnitX + accUnitY * dUnitY + 1);
      dvx *= fudge;
      dvy *= fudge;
      const dMag = length(dvx, dvy);
      if (dMag > 0) {
        // STOP fudge — full stop along the facing direction when the net
        // acceleration is opposite the velocity normal to facing
        // (Ship.cpp:5626-5638); the normal projections use Angle::Unit().
        if (input.stop) {
          const vNormal = state.vx * u.x + state.vy * u.y;
          const aNormal = dvx * u.x + dvy * u.y;
          if ((aNormal > 0) !== (vNormal > 0) && Math.abs(aNormal) > Math.abs(vNormal)) {
            dvx = -vNormal * u.x;
            dvy = -vNormal * u.y;
          }
        }
        state.vx += dvx;
        state.vy += dvy;
      }
    }
  }

  state.speed = speedOf(state);
  state.x += state.vx;
  state.y += state.vy;
  return state;
}

// --- autopilot ─────────────────────────────────────────────────────────────
// The reference's MoveTo (AI.cpp) — a stationary target. Returns the command
// for one step and whether the ship has arrived.

export interface AutopilotCommand {
  input: FlightInput;
  // The ship has arrived (within the radius and slow).
  done: boolean;
}

export function flyTo(
  state: FlightState,
  physics: ShipPhysics,
  targetX: number,
  targetY: number,
  radius: number,
  slow: number,
  // The cruise cap (SPEC-0038): the thrust ceiling reads this fraction of
  // max velocity. The default 1 is the reference's rush; the traffic's
  // unhurried approach passes its fraction. The stopping/reversing logic is
  // untouched — only the thrust gate scales.
  cruiseFraction = 1,
): AutopilotCommand {
  const dpX = targetX - state.x;
  const dpY = targetY - state.y;
  const dpLen = length(dpX, dpY);
  const speed = speedOf(state);

  // Is the ship close enough and slow enough to be done?
  const isClose = dpLen < radius;
  if (isClose && speed < slow) {
    return { input: { ...NO_INPUT }, done: true };
  }

  // Where will this ship actually stop, given its current speed?
  const stopping = stoppingPoint(state, physics);
  const shouldReverse = stopping.shouldReverse;
  // The reference recomputes dp from the stopping point and works with that.
  const bvX = targetX - stopping.x;
  const bvY = targetY - stopping.y;
  const bvLen = length(bvX, bvY);

  // Is the facing direction aligned with the target direction with sufficient
  // precision? (The reference's isFacing: tv.Unit().Dot(angle.Unit()) > .95 —
  // the angle side is the table lookup at the quantized facing.)
  let accUnitX = 0;
  let accUnitY = 0;
  if (bvLen > 0) {
    accUnitX = bvX / bvLen;
    accUnitY = bvY / bvLen;
  }
  const angleUnit = facingUnit(state.facing);
  const isFacing = (accUnitX * angleUnit.x + accUnitY * angleUnit.y) > 0.95;

  const command: FlightInput = { thrust: false, reverse: false, stop: false, turn: 0 };

  // The reference's turn rule: turn unless close, aligned and reversing.
  if (!isClose || (!isFacing && !shouldReverse)) {
    command.turn = turnToward(state, bvX, bvY, physics);
  }

  // Drag is not applied when not thrusting, so stop thrusting when close to
  // max speed to save energy. Work with a slightly lower maximum velocity —
  // scaled by the cruise fraction (SPEC-0038; 1 keeps the reference's rush).
  // (The reference also folds in the afterburner max velocity here; none is
  // modeled.)
  const maxVelocity = physics.maxVelocity > 0
    ? physics.maxVelocity * 0.99 * cruiseFraction
    : 0;
  const velX = state.vx;
  const velY = state.vy;
  const velLen = length(velX, velY);
  const velocityAligned = velLen > 0 && bvLen > 0
    ? (velX / velLen) * accUnitX + (velY / velLen) * accUnitY
    : 0;
  // The reference compares the squared velocity length (LengthSquared) with
  // the squared max velocity — no square root on that side (AI.cpp MoveTo).
  if (isFacing && (velX * velX + velY * velY <= maxVelocity * maxVelocity || velocityAligned < 0.95)) {
    command.thrust = true;
  } else if (shouldReverse) {
    command.turn = turnToward(state, velX, velY, physics);
    command.reverse = true;
  }

  return { input: command, done: false };
}

// The reference's StoppingPoint (AI.cpp) — the point at which this ship would
// stop if it now turned around and thrust hard (or used its reverse thruster
// if that is faster). The reference uses the crew-scaled acceleration/turn
// rate; a fully crewed ship (the milestone's player ships always are) has
// crew ratios of 1, so the plain rates are the same values.
function stoppingPoint(state: FlightState, physics: ShipPhysics): { x: number; y: number; shouldReverse: boolean } {
  const velocityX = state.vx;
  const velocityY = state.vy;
  const v = length(velocityX, velocityY);
  if (v === 0) return { x: state.x, y: state.y, shouldReverse: false };

  // Angle::Unit() at the quantized facing (the reference's angle.Unit()).
  const u = facingUnit(state.facing);

  const acceleration = physics.acceleration;
  const turnRate = physics.turnRate;
  // "This assumes you're facing exactly the wrong way." — the reference's
  // -velocity.Unit().Dot(angle.Unit()) (AI.cpp StoppingPoint).
  const degreesToTurn = TO_DEG * Math.acos(Math.max(-1, Math.min(1, -(velocityX / v * u.x + velocityY / v * u.y))));
  let stopDistance = v * (degreesToTurn / turnRate);
  stopDistance += 0.5 * v * v / Math.max(acceleration, 0.001);

  let shouldReverse = false;
  if (physics.reverseThrust > 0 && physics.reverseAcceleration > 0) {
    const reverseAcceleration = physics.reverseAcceleration;
    let reverseDistance = v * (180. - degreesToTurn) / turnRate;
    reverseDistance += 0.5 * v * v / reverseAcceleration;
    if (reverseDistance < stopDistance) {
      shouldReverse = true;
      stopDistance = reverseDistance;
    }
  }

  return {
    x: state.x + velocityX / v * stopDistance,
    y: state.y + velocityY / v * stopDistance,
    shouldReverse,
  };
}

// The reference's TurnToward (AI.cpp:2572-2612) — the fractional turn command
// to turn the ship toward the given direction.
function turnToward(state: FlightState, vectorX: number, vectorY: number, physics: ShipPhysics): number {
  const vectorLenSq = vectorX * vectorX + vectorY * vectorY;
  if (vectorLenSq === 0) return 0;
  const vectorLen = Math.sqrt(vectorLenSq);
  // The reference's facing is the table lookup at the quantized angle
  // (AI.cpp TurnToward: ship.Facing().Unit()).
  const facing = facingUnit(state.facing);

  const cross = vectorX * facing.y - vectorY * facing.x;
  const dot = vectorX * facing.x + vectorY * facing.y;

  if (dot > 0) {
    // Precision (0.9999): the max angle between the facing and target
    // directions that does not require any turn command. The reference's
    // close test uses vector.LengthSquared() — no square root (AI.cpp).
    const precision = 0.9999;
    const close = precision < 1 && precision > 0 && dot * dot >= precision * vectorLenSq;
    const angle = Math.asin(Math.max(-1, Math.min(1, cross / vectorLen))) * TO_DEG;
    // If the angle is smaller than one step of turning, command a fraction.
    if (Math.abs(angle) < physics.turnRate) {
      if (close) return 0;
      return -angle / physics.turnRate;
    }
  }

  const left = cross < 0;
  // The reference returns `left - !left`, i.e. +1 when the target is to the
  // left-sign (cross < 0) and -1 otherwise — see AI::TurnToward.
  return left ? 1 : -1;
}

// --- the stop ─────────────────────────────────────────────────────────────
// The reference's Stop order (AI.cpp: Stop): turn around and thrust forward,
// or — if the ship has a reverse thruster and it is faster — turn toward the
// velocity and reverse. With a maxSpeed the ship only needs to slow to that
// speed (the jump approach); with a direction the ship also ends up facing
// that direction (the extra turning time is folded into the comparison).
// Returns done once the ship is at (or below) the target speed.
export interface StopCommand {
  input: FlightInput;
  done: boolean;
}

export function stopCommand(
  state: FlightState,
  physics: ShipPhysics,
  maxSpeed = 0,
  direction?: { x: number; y: number },
): StopCommand {
  const speed = speedOf(state);

  // If asked for a complete stop, the ship needs to be going much slower.
  if (speed <= (maxSpeed > 0 ? maxSpeed : VELOCITY_ZERO)) {
    return { input: { ...NO_INPUT }, done: true };
  }
  // The STOP flag (the full-stop fudge in stepFlight) is only set for a
  // complete stop — the reference sets Command::STOP only when !maxSpeed.
  const stopFlag = maxSpeed <= 0;

  // If you're moving slow enough that one frame of acceleration could bring
  // you to a stop, make sure you're pointed perfectly in the right direction.
  // This is a fudge factor for how straight you must be facing: it increases
  // from 0.8 when it will take many frames to stop, to nearly 1 when it will
  // take less than 1 frame to stop.
  const stopTime = speed / Math.max(physics.acceleration, 0.001);
  const limit = 0.8 + 0.2 / (1 + stopTime * stopTime * stopTime * 0.001);

  // Angle::Unit() at the quantized facing (AI.cpp Stop: angle.Unit()).
  const u = facingUnit(state.facing);
  const velUnitX = state.vx / speed;
  const velUnitY = state.vy / speed;
  const facingDot = velUnitX * u.x + velUnitY * u.y;

  // If you have a reverse thruster, figure out whether using it is faster
  // than turning around and using your main thruster.
  if (physics.reverseThrust > 0 && physics.reverseAcceleration > 0) {
    const degreesToTurn = TO_DEG * Math.acos(Math.max(-1, Math.min(1, -(velUnitX * u.x + velUnitY * u.y))));
    let forwardTime = degreesToTurn / Math.max(physics.turnRate, 0.001) + stopTime;
    let reverseTime = (180. - degreesToTurn) / Math.max(physics.turnRate, 0.001)
      + speed / physics.reverseAcceleration;

    // If you want to end up facing a specific direction, add the extra
    // turning time.
    if (direction) {
      const dirLen = length(direction.x, direction.y);
      if (dirLen > 0) {
        const dirX = direction.x / dirLen;
        const dirY = direction.y / dirLen;
        // Time to turn from facing backwards to target:
        const degreesFromBackwards = TO_DEG * Math.acos(
          Math.max(-1, Math.min(1, dirX * -velUnitX + dirY * -velUnitY)));
        forwardTime += degreesFromBackwards / Math.max(physics.turnRate, 0.001);
        // Time to turn from facing forwards to target:
        const degreesFromForward = TO_DEG * Math.acos(
          Math.max(-1, Math.min(1, dirX * u.x + dirY * u.y)));
        reverseTime += degreesFromForward / Math.max(physics.turnRate, 0.001);
      }
    }

    if (reverseTime < forwardTime) {
      const turn = turnToward(state, state.vx, state.vy, physics);
      // The idle-gate override (issue #43 / SPEC-0022): on a full stop, a
      // command that turns nothing and reverses nothing is a freeze — see
      // the forward path's comment below for the mechanism; the same
      // disagreement applies to this path (the close window zeroes the turn
      // toward the velocity while the limit gate withholds the reverse).
      const idle = stopFlag && turn === 0;
      return {
        input: { thrust: false, reverse: (facingDot > limit) || idle, stop: stopFlag, turn },
        done: false,
      };
    }
  }

  const turn = turnToward(state, -state.vx, -state.vy, physics);
  // The idle-gate override (issue #43 / SPEC-0022). The reference's two
  // fudges can disagree into a permanent freeze: TurnToward's close window
  // (AI.cpp:2583, precision 0.9999) zeroes the turn once the ship faces
  // retrograde within arccos(√0.9999) ≈ 0.573°, while the limit gate above
  // (AI.cpp:2690-2691) withholds the thrust until the alignment is tighter
  // than that — at low speed the limit climbs toward 1 (stopTime → 0), and
  // the demanded alignment shrinks below the close window's 0.573° (at the
  // traced hang's speed: < 0.044°). Between the two windows the command is
  // idle — no turn, no thrust, and no drag (drag only rides thrust,
  // Ship.cpp:5611) — so nothing about the state changes and the ship coasts
  // forever above VELOCITY_ZERO with the Stop order still active. The
  // velocity gets there on its own: as the deceleration crosses the
  // facing-parallel component through zero, the perpendicular one survives
  // (only dragForce decays it — ~0.9%/step on the Shuttle), so the velocity
  // direction weathervanes off exact retrograde and the final step lands
  // inside the gap band (speed < 0.63 × Acceleration, alignment inside the
  // close window but outside the limit gate).
  //
  // The override commands the withheld thrust exactly where the reference's
  // command is idle on a full stop (stopFlag): the ship faces retrograde
  // inside the close window, so the STOP fudge (Ship.cpp:5626) fires — in
  // the idle band the speed is below Acceleration, so |aNormal| > |vNormal|
  // holds — and cancels the facing-parallel velocity in one step, leaving
  // at most speed × sin(0.573°) ≈ 1% of it: the done threshold follows
  // within two steps wherever the anti-overshoot bound holds (Acceleration
  // ≲ 0.16 — measured for every human-catalog model but the Dagger, which
  // measures 36 steps; REQ-0022.2), with no overshoot (the fudge is
  // precisely the anti-overshoot mechanism; the limit gate is its
  // alignment belt). The reference — v0.11.4 and upstream master alike —
  // has no such override and freezes; the port deviates only in those
  // frozen states (SPEC-0022, DESIGN.md §10 — the owner's keep-fix
  // decision, 2026-12-09). The partial
  // stop (maxSpeed > 0, the jump approach) keeps the reference's command
  // exactly: its done threshold is maxSpeed, and the fudge is off there.
  const idle = stopFlag && turn === 0;
  return {
    input: { thrust: (facingDot < -limit) || idle, reverse: false, stop: stopFlag, turn },
    done: false,
  };
}

// --- the reverse key (owner-reported defect: "down key won't make ship face
// retrograde ... impossible to slow down") ------------------------------------
// The reference's blind BACK command thrusts straight backwards along the
// facing (DoMovement: thrustCommand = FORWARD − BACK, Ship.cpp:5573) — it
// never orients the ship. The reference's DECELERATION ORIENTATION lives in
// its AI: AI::Stop (AI.cpp:2678-2740, ported above as stopCommand) compares
// the forward path (turn to retrograde + main-engine stop, forwardTime)
// against the reverse path (turn toward the velocity + reverse-thruster
// stop, reverseTime) and takes the faster — so a ship with reverse thrusters
// uses them whenever they are the quicker stop, and a ship that ALREADY
// faces retrograde stops with its forward engine (the reference's own
// smartness). The reference runs AI::Stop as an ORDER (Shift+S); the owner
// asked for the same behavior on the held reverse key.
//
// The reference's simpler cruise-reverse branch (AI.cpp:2669-2672, inside
// MoveTo: turn toward the velocity + BACK) only covers the reverse path of
// a target approach — StoppingPoint decides shouldReverse there. AI::Stop is
// the target-less stop maneuver and the one this builds for the key.
//
// The latch: the reference's Stop ORDER removes itself once done. A held
// key has no removal, so this build latches — once the orientation logic has
// brought the ship to rest, the key reverses (pure BACK thrust, backing up
// along the facing) until the key is released or a thrust key joins. Without
// the latch the ship would oscillate around zero: reverse one step, stop
// the next. The reference's Stop order (Shift+S) keeps its own behavior.
export interface ReverseKeyResult {
  input: FlightInput;
  // The latch state for the next step: true once the stop completed (the
  // key now reverses), false while the orientation logic runs. Reset by the
  // caller when the key is released or a thrust key is held.
  smartStopped: boolean;
}

export function reverseKeyCommand(
  state: FlightState,
  physics: ShipPhysics,
  smartStopped: boolean,
): ReverseKeyResult {
  // Backing up: pure reverse thrust along the facing (DoMovement's BACK).
  // A ship without a reverse thruster does not move (Ship.cpp:5583-5585 —
  // the reference ignores the command; stepFlight does the same).
  if (smartStopped) return { input: { ...NO_INPUT, reverse: true }, smartStopped: true };
  const result = stopCommand(state, physics);
  if (result.done) return { input: { ...NO_INPUT, reverse: true }, smartStopped: true };
  return { input: result.input, smartStopped: false };
}

// --- landing ----------------------------------------------------------------

// Is the ship over the planet and slow enough to land — the reference's
// Ship::CanLand(): speed < 1.0 units/step, inside the planet's radius, with
// the planet targeted. (The reference also checks the planet's accessibility
// and politics; those are not modeled here — docs/LIMITS.md.)
export function canLand(state: FlightState, physics: ShipPhysics, planetX: number, planetY: number, landRadius: number): boolean {
  if (physics.maxVelocity <= 0) return false;
  // distance.Length() < Radius() and velocity.Length() < 1 (Ship.cpp:2947-2963).
  const dist = length(state.x - planetX, state.y - planetY);
  if (dist > landRadius) return false;
  return state.speed < 1.0;
}

// --- jumping ----------------------------------------------------------------

export interface JumpContext {
  state: FlightState;
  physics: ShipPhysics;
  hasHyperdrive: boolean;
  // The installed hyperdrive's "jump speed" (e.g. 0.2 u/step for the Shuttle).
  jumpSpeed: number;
  // The installed drive's "scram drive" threshold (0 = none).
  scramThreshold: number;
  // The current system's map position and the target system's map position
  // (the systems.txt "pos" lines). Null target = no jump target selected.
  systemPosition: { x: number; y: number };
  targetPosition: { x: number; y: number } | null;
  // The current system's hyperspace departure distance (the "departure"
  // line; the reference also folds in the gamerule minimum, which is 0).
  departureDistance: number;
}

export interface JumpReadiness {
  ready: boolean;
  // Why the ship cannot jump yet ('' when ready) — honest reasons only.
  reason: string;
}

// The reference's Ship::IsReadyToJump() (Ship.cpp), hyperdrive path: the ship
// must have a hyperdrive, a target system, be outside the system's departure
// distance, be aligned (scram drive) or slow (hyperdrive), and face the
// target system within one turn step. The fuel check is not modeled (no fuel
// model — docs/LIMITS.md).
export function isReadyToJump(ctx: JumpContext): JumpReadiness {
  const { state, physics } = ctx;
  // The reference gates on the drive's presence (HasHyperdrive / HasJumpDrive),
  // not on a stated jump speed: the Scram Drive states no "jump speed" (it
  // gates on the deviation instead, Ship.cpp:3118-3127), so a jumpSpeed <= 0
  // guard would lock every scram-drive hull out of jumping. A drive that
  // states neither a jump speed nor a scram threshold is malformed data — the
  // speed gate below reads as open for it (no real drive does).
  if (!ctx.hasHyperdrive) {
    return { ready: false, reason: 'No hyperdrive installed' };
  }
  if (!ctx.targetPosition) {
    return { ready: false, reason: 'No jump target selected' };
  }

  // The direction from the current system to the target system (map plane).
  const dirX = ctx.targetPosition.x - ctx.systemPosition.x;
  const dirY = ctx.targetPosition.y - ctx.systemPosition.y;
  const dirLen = length(dirX, dirY);
  if (dirLen === 0) {
    // Both systems at the same map position — the reference's direction would
    // be a zero vector; treat the ship as aligned.
    return { ready: true, reason: '' };
  }
  const dirUnitX = dirX / dirLen;
  const dirUnitY = dirY / dirLen;

  // The ship can only enter hyperspace from outside the departure distance.
  const departure = Math.max(ctx.departureDistance, 0);
  if (state.x * state.x + state.y * state.y <= departure * departure) {
    return { ready: false, reason: 'Too close to the system center to jump' };
  }

  const speed = speedOf(state);
  if (ctx.scramThreshold > 0) {
    // A scram drive checks the deviation from the jump direction instead of
    // the speed (the reference's else-if: the speed gate does not apply).
    // deviation = |direction.Unit().Cross(velocity)|.
    const deviation = Math.abs(dirUnitX * state.vy - dirUnitY * state.vx);
    if (deviation > ctx.scramThreshold) {
      return { ready: false, reason: 'Off course for the jump — align with the target system' };
    }
  } else if (ctx.jumpSpeed > 0 && speed > ctx.jumpSpeed) {
    return { ready: false, reason: 'Slow below the hyperdrive jump speed to warp' };
  }

  // Figure out if we're within one turn step of facing this system
  // (Ship.cpp:3130-3137). Everything here is integer angle steps: the
  // reference turns the quantized angle by one quantized turn step —
  // `angle + TurnRate() * (left - !left)`, where the implicit Angle(double)
  // rounds the rate to whole steps (Angle.cpp:79-86) — and compares the
  // result to Angle(direction) with integer equality.
  const facing = facingUnit(state.facing);
  const left = dirUnitX * facing.y - dirUnitY * facing.x < 0;
  const turnStep = llround(physics.turnRate * DEG_TO_STEP);
  const turnedFacing = (state.facing + (left ? turnStep : -turnStep)) & ANGLE_MASK;
  const turned = facingUnit(turnedFacing);
  const stillLeft = dirUnitX * turned.y - dirUnitY * turned.x < 0;
  const targetSteps = angleToSteps({ x: dirUnitX, y: dirUnitY });
  if (left === stillLeft && turnedFacing !== targetSteps) {
    return { ready: false, reason: 'Point at the target system to jump' };
  }

  return { ready: true, reason: '' };
}

// The reference's AI::PrepareForHyperspace() (AI.cpp), hyperdrive path: while
// the jump is requested but the ship is not ready, maneuver — fly out of the
// departure distance, bleed off speed (or align for a scram drive), and end
// up facing the target system. Returns the command for one step.
export function prepareForHyperspace(ctx: JumpContext): FlightInput {
  const { state, physics } = ctx;
  if (!ctx.hasHyperdrive || !ctx.targetPosition) {
    return { ...NO_INPUT };
  }

  // The direction to the target system (map plane), unnormalized.
  const dirX = ctx.targetPosition.x - ctx.systemPosition.x;
  const dirY = ctx.targetPosition.y - ctx.systemPosition.y;
  const dirLen = length(dirX, dirY);
  if (dirLen === 0) return { ...NO_INPUT };
  const dirUnitX = dirX / dirLen;
  const dirUnitY = dirY / dirLen;

  const departure = Math.max(ctx.departureDistance, 0);
  // The reference adds a safety offset to the squared departure distance for
  // the approach, then moves to the closest point outside it — radially
  // outward from the ship's own position (AI.cpp:2759:
  // `ship.Position().Unit() * (departure + SAFETY_OFFSET)`), not toward the
  // target system. A zero position's Unit() is (1, 0) (Point.cpp:324-345).
  const squaredDeparture = departure * departure + SAFETY_OFFSET;
  if (state.x * state.x + state.y * state.y < squaredDeparture) {
    // Inside the departure distance — move to the closest point outside it.
    const posLen = length(state.x, state.y);
    const radialX = posLen > 0 ? state.x / posLen : 1;
    const radialY = posLen > 0 ? state.y / posLen : 0;
    const pointX = radialX * (departure + SAFETY_OFFSET);
    const pointY = radialY * (departure + SAFETY_OFFSET);
    return flyTo(state, physics, pointX, pointY, 0, 0).input;
  }

  if (ctx.scramThreshold > 0) {
    // Need to maneuver; the deviation from the jump direction must come
    // within the scram threshold.
    const normalX = -dirUnitY;
    const normalY = dirUnitX;
    const deviation = state.vx * normalX + state.vy * normalY;
    if (Math.abs(deviation) > ctx.scramThreshold) {
      // Angle::Unit() at the quantized facing (AI.cpp PrepareForHyperspace:
      // ship.Facing().Unit()).
      const facing = facingUnit(state.facing);
      let maneuverX = dirUnitX;
      let maneuverY = dirUnitY;
      if ((facing.x * normalX + facing.y * normalY < 0) === (deviation < 0)) {
        // Thrusting from this angle is counterproductive.
        maneuverX = -deviation * normalX;
        maneuverY = -deviation * normalY;
      } else {
        // How much correction will be applied to the deviation by thrusting
        // from this angle as I turn back toward the jump direction.
        const thrust: FlightInput = { thrust: true, reverse: false, stop: false, turn: 0 };
        const cos = facing.x * dirUnitX + facing.y * dirUnitY;
        const turnRateRadians = physics.turnRate * DEG_TO_RAD;
        const correctionWhileTurning = Math.abs(1 - cos) * physics.acceleration / turnRateRadians;
        if (Math.abs(deviation) - correctionWhileTurning > ctx.scramThreshold) {
          maneuverX = -deviation * normalX;
          maneuverY = -deviation * normalY;
        }
        // Thrust while turning (the reference sets Command::FORWARD here).
        return { ...thrust, turn: turnToward(state, maneuverX, maneuverY, physics) };
      }
      return { ...NO_INPUT, turn: turnToward(state, maneuverX, maneuverY, physics) };
    }
    return { ...NO_INPUT };
  }

  // Hyperdrive without a scram drive: stop in the fastest way to end facing
  // the target system's direction.
  const result = stopCommand(state, physics, ctx.jumpSpeed, { x: dirUnitX, y: dirUnitY });
  if (result.done) {
    // Stopped slow enough — keep facing the target system.
    return { ...NO_INPUT, turn: turnToward(state, dirUnitX, dirUnitY, physics) };
  }
  return result.input;
}

// --- hyperspace (the reference's DoHyperspaceLogic constants) ---------------

// Number of frames it takes to enter or exit hyperspace (HYPER_C).
export const HYPERSPACE_ENTRY_STEPS = 100;
// Rate the ship accelerates and slows down when exiting hyperspace (HYPER_A).
export const HYPERSPACE_ACCEL = 2.0;
// The exit distance from the target: (HYPER_C² × 0.5 × HYPER_A) + HYPER_D.
// The reference adds the system's extra arrival distance on top of this base
// (SPEC-0005) — see extraHyperArrivalDistance and the caller in FlightScreen.
export const HYPERSPACE_EXIT_DISTANCE =
  (HYPERSPACE_ENTRY_STEPS * HYPERSPACE_ENTRY_STEPS) * 0.5 * HYPERSPACE_ACCEL + 1000.0;

// The arrival-distance gamerules the reference ships with (data/gamerules.txt:
// 29-33 — "system arrival min" unset at :29, "habitable based arrival distance"
// true, "habitable arrival min" 500, "habitable arrival max" 5000). gamerules.txt is
// not loaded yet (Milestone 4), so these constants are the values used until
// it is (SPEC-0005); they are what System::ExtraHyperArrivalDistance reads
// (System.cpp:849-866).
export interface ArrivalGamerules {
  habitableBased: boolean;
  habitableMin: number | null;
  habitableMax: number | null;
  systemArrivalMin: number | null;
}

export const SHIPPED_ARRIVAL_GAMERULES: ArrivalGamerules = {
  habitableBased: true,
  habitableMin: 500,
  habitableMax: 5000,
  systemArrivalMin: null,
};

// The reference's System::ExtraHyperArrivalDistance (System.cpp:849-866): the
// system's explicit `arrival` distance wins; else, when habitable-based arrival
// distance is on, the habitable distance clamped to [habitableMin, habitableMax];
// then the maximum with the system-arrival-min gamerule when that is set.
// `habitable` is the system's habitable distance (ScenePlacement.habitable).
export function extraHyperArrivalDistance(
  system: System,
  habitable: number,
  gamerules: ArrivalGamerules = SHIPPED_ARRIVAL_GAMERULES,
): number {
  let distance = 0;
  if (system.extraHyperArrivalDistance !== null) {
    distance = system.extraHyperArrivalDistance;
  } else if (gamerules.habitableBased) {
    const min = gamerules.habitableMin ?? 0;
    const max = gamerules.habitableMax ?? Infinity;
    distance = Math.max(min, Math.min(habitable, max));
  }
  if (gamerules.systemArrivalMin !== null) distance = Math.max(distance, gamerules.systemArrivalMin);
  return distance;
}

// The reference's exit velocity: max(HYPER_A, MaxVelocity()), lowered to the
// speed at which the ship can still stop within HYPER_D (the altV root of
// DoHyperspaceLogic's exit computation).
export function hyperspaceExitVelocity(physics: ShipPhysics): number {
  const exitV = Math.max(HYPERSPACE_ACCEL, physics.maxVelocity);
  // A ship with no thrust or no turn rate: the reference's algebra degenerates
  // (inf/NaN), and its `altV > 0` filter rejects the result — the plain
  // exitV stands.
  if (physics.acceleration <= 0 || physics.turnRate <= 0) return exitV;
  const a = (0.5 / physics.acceleration) - 0.25;
  const b = 150. / physics.turnRate;
  const discriminant = b * b - 4.0 * a * -1000.0;
  if (discriminant > 0.0) {
    const altV = (-b + Math.sqrt(discriminant)) / (2.0 * a);
    if (altV > 0.0 && altV < exitV) return altV;
  }
  return exitV;
}

// The reference's exit position: the ship leaves hyperspace `distance` away
// from the target point, on the side opposite its facing, so it decelerates
// toward the target — `position = target − distance × angle.Unit()`, the table
// lookup at the quantized angle (Ship.cpp DoHyperspaceLogic). `distance` is the
// base HYPERSPACE_EXIT_DISTANCE plus the system's extra arrival distance
// (SPEC-0005); it defaults to the base for callers that do not carry one.
export function hyperspaceExitPosition(
  targetX: number,
  targetY: number,
  facingSteps: number,
  distance: number = HYPERSPACE_EXIT_DISTANCE,
): { x: number; y: number } {
  const facing = facingUnit(facingSteps);
  return {
    x: targetX - distance * facing.x,
    y: targetY - distance * facing.y,
  };
}

// The reference's hyperspace exit placement (Ship::DoHyperspaceLogic,
// SPEC-0005): the exit distance is the base HYPERSPACE_EXIT_DISTANCE plus the
// system's extra arrival distance, and the target is the system center when
// that extra is non-zero — "Except when you arrive at an extra distance from
// the target, in that case always use the system-center as target"
// (Ship.cpp:5308-5325) — else the arrival target (the planet path,
// FlightScreen.arrivalTargetPoint). `arrivalTarget` is the planet target used
// only when the extra is zero; `habitable` is the system's habitable distance
// (ScenePlacement.habitable). Returns the exit position.
export function hyperspaceExit(
  system: System | null,
  habitable: number,
  arrivalTarget: { x: number; y: number },
  facingSteps: number,
): { x: number; y: number } {
  const extra = system ? extraHyperArrivalDistance(system, habitable) : 0;
  const distance = HYPERSPACE_EXIT_DISTANCE + extra;
  const target = extra === 0 ? arrivalTarget : { x: 0, y: 0 };
  return hyperspaceExitPosition(target.x, target.y, facingSteps, distance);
}

export function distanceToPlanet(state: FlightState, planetX: number, planetY: number): number {
  return length(state.x - planetX, state.y - planetY);
}