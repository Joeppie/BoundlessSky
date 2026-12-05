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
//
// Not modeled (documented in docs/LIMITS.md): energy/heat/fuel gating
// (NeedsEnergy drift-stop, thrust costs), afterburner thrust, crew scaling of
// acceleration/turn (CrewAcceleration/CrewTurnRate — a healthy player ship is
// fully crewed, so the ratios are 1), and jump fuel cost (IsReadyToJump's
// fuel check).

import type { Ship } from './Ship.ts';

// --- units ────────────────────────────────────────────────────────────────

const DEG_TO_RAD = Math.PI / 180;
const TO_DEG = 180 / Math.PI;
// The reference's thresholds (AI.cpp): a ship at or below this speed counts
// as stopped, and the departure-point approach keeps this much extra room.
const VELOCITY_ZERO = 0.001;
const SAFETY_OFFSET = 1.0;

// Clock orientation, 0 degrees = up (0,-1), increasing clockwise.
// The reference's Angle::Unit() (Angle.cpp): (sin a, -cos a).
export function directionUnit(facingDeg: number): { x: number; y: number } {
  const a = facingDeg * DEG_TO_RAD;
  return { x: Math.sin(a), y: -Math.cos(a) };
}

// The reference's Angle(Point) (Angle.cpp): TO_DEG * atan2(x, -y).
export function angleOf(point: { x: number; y: number }): number {
  return TO_DEG * Math.atan2(point.x, -point.y);
}

export function wrapDegrees(degrees: number): number {
  let d = degrees % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

// --- config ────────────────────────────────────────────────────────────────

// The movement inputs, derived from the ship's aggregated attributes
// (ShipInfo.physicsInputs) the way the reference's ShipAttributeCache derives
// them (ship/ShipAttributeCache.cpp: drag, thrust, turn and the
// 1 + reduction/multiplier values).
export interface PhysicsInputs {
  // Mass with no cargo (the reference's Mass() without carried cargo).
  emptyMass: number;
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
  // NaN physics model.
  const mass = Math.max(inputs.emptyMass, 1) / Math.max(inputs.inertiaReduction, 0.01);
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
  // Facing in degrees (clock orientation).
  facing: number;
  // Speed in units per step (kept in sync with vx/vy).
  speed: number;
}

export function createFlightState(x: number, y: number, facingDeg: number): FlightState {
  return { x, y, vx: 0, vy: 0, facing: facingDeg, speed: 0 };
}

export function speedOf(state: FlightState): number {
  return Math.hypot(state.vx, state.vy);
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
  // Turning — applied before thrust, at the ship's turn rate.
  const turnCmd = Math.max(-1, Math.min(1, input.turn));
  if (turnCmd !== 0 && physics.turnRate > 0) {
    state.facing = wrapDegrees(state.facing + turnCmd * physics.turnRate);
  }

  const a = state.facing * DEG_TO_RAD;
  const ux = Math.sin(a);
  const uy = -Math.cos(a);

  let ax = 0;
  let ay = 0;
  if (input.thrust) {
    ax += ux * physics.acceleration;
    ay += uy * physics.acceleration;
  } else if (input.reverse && physics.reverseThrust > 0) {
    // Reverse accelerates backward along the facing direction —
    // the reference's angle.Unit() * thrustCommand * reverseAcceleration
    // with thrustCommand = -1. A reverse command with no reverse thruster is
    // ignored (the reference does not even slow under drag for it).
    ax -= ux * physics.reverseAcceleration;
    ay -= uy * physics.reverseAcceleration;
  }

  const hasAcc = ax !== 0 || ay !== 0;
  if (hasAcc) {
    // dragAcceleration = acceleration − velocity × dragForce × accelerationMult
    let dvx = ax - state.vx * physics.dragForce * physics.accelerationMult;
    let dvy = ay - state.vy * physics.dragForce * physics.accelerationMult;
    const dvxMag = Math.hypot(dvx, dvy);
    if (dvxMag > 0) {
      // Scale by 0.5 × (1 + dot(thrust̂, draĝ)) so the drag cannot push the
      // ship into a direction it did not aim for. A zero thrust direction
      // vector returns (1,0) in the reference.
      const accMag = Math.hypot(ax, ay);
      const accUnitX = accMag > 0 ? ax / accMag : 1;
      const accUnitY = accMag > 0 ? ay / accMag : 0;
      const dUnitX = dvx / dvxMag;
      const dUnitY = dvy / dvxMag;
      const fudge = 0.5 * (accUnitX * dUnitX + accUnitY * dUnitY + 1);
      dvx *= fudge;
      dvy *= fudge;
      const dMag = Math.hypot(dvx, dvy);
      if (dMag > 0) {
        // STOP fudge — full stop along the facing direction when the net
        // acceleration is opposite the velocity normal to facing.
        if (input.stop) {
          const vNormal = state.vx * ux + state.vy * uy;
          const aNormal = dvx * ux + dvy * uy;
          if ((aNormal > 0) !== (vNormal > 0) && Math.abs(aNormal) > Math.abs(vNormal)) {
            dvx = -vNormal * ux;
            dvy = -vNormal * uy;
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
): AutopilotCommand {
  const dpX = targetX - state.x;
  const dpY = targetY - state.y;
  const dpLen = Math.hypot(dpX, dpY);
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
  const bvLen = Math.hypot(bvX, bvY);

  // Is the facing direction aligned with the target direction with sufficient
  // precision? (The reference's isFacing: tv.Unit().Dot(angle.Unit()) > .95.)
  let accUnitX = 0;
  let accUnitY = 0;
  if (bvLen > 0) {
    accUnitX = bvX / bvLen;
    accUnitY = bvY / bvLen;
  }
  const a = state.facing * DEG_TO_RAD;
  const angleUnitX = Math.sin(a);
  const angleUnitY = -Math.cos(a);
  const isFacing = (accUnitX * angleUnitX + accUnitY * angleUnitY) > 0.95;

  const command: FlightInput = { thrust: false, reverse: false, stop: false, turn: 0 };

  // The reference's turn rule: turn unless close, aligned and reversing.
  if (!isClose || (!isFacing && !shouldReverse)) {
    command.turn = turnToward(state, bvX, bvY, physics);
  }

  // Drag is not applied when not thrusting, so stop thrusting when close to
  // max speed to save energy. Work with a slightly lower maximum velocity.
  // (The reference also folds in the afterburner max velocity here; none is
  // modeled.)
  const maxVelocity = physics.maxVelocity > 0 ? physics.maxVelocity * 0.99 : 0;
  const velX = state.vx;
  const velY = state.vy;
  const velLen = Math.hypot(velX, velY);
  const velocityAligned = velLen > 0 && bvLen > 0
    ? (velX / velLen) * accUnitX + (velY / velLen) * accUnitY
    : 0;
  if (isFacing && (speed * speed <= maxVelocity * maxVelocity || velocityAligned < 0.95)) {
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
  const v = Math.hypot(velocityX, velocityY);
  if (v === 0) return { x: state.x, y: state.y, shouldReverse: false };

  const a = state.facing * DEG_TO_RAD;
  const unitX = Math.sin(a);
  const unitY = -Math.cos(a);

  const acceleration = physics.acceleration;
  const turnRate = physics.turnRate;
  // "This assumes you're facing exactly the wrong way."
  const degreesToTurn = TO_DEG * Math.acos(Math.max(-1, Math.min(1, -(velocityX / v * unitX + velocityY / v * unitY))));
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

// The reference's TurnToward (AI.cpp) — the fractional turn command to turn
// the ship toward the given direction.
function turnToward(state: FlightState, vectorX: number, vectorY: number, physics: ShipPhysics): number {
  const vectorLen = Math.hypot(vectorX, vectorY);
  if (vectorLen === 0) return 0;
  const a = state.facing * DEG_TO_RAD;
  const facingX = Math.sin(a);
  const facingY = -Math.cos(a);

  const cross = vectorX * facingY - vectorY * facingX;
  const dot = vectorX * facingX + vectorY * facingY;

  if (dot > 0) {
    // Precision (0.9999): the max angle between the facing and target
    // directions that does not require any turn command.
    const precision = 0.9999;
    const close = precision < 1 && precision > 0 && dot * dot >= precision * vectorLen * vectorLen;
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

  const a = state.facing * DEG_TO_RAD;
  const unitX = Math.sin(a);
  const unitY = -Math.cos(a);
  const velUnitX = state.vx / speed;
  const velUnitY = state.vy / speed;
  const facingDot = velUnitX * unitX + velUnitY * unitY;

  // If you have a reverse thruster, figure out whether using it is faster
  // than turning around and using your main thruster.
  if (physics.reverseThrust > 0 && physics.reverseAcceleration > 0) {
    const degreesToTurn = TO_DEG * Math.acos(Math.max(-1, Math.min(1, -(velUnitX * unitX + velUnitY * unitY))));
    let forwardTime = degreesToTurn / Math.max(physics.turnRate, 0.001) + stopTime;
    let reverseTime = (180. - degreesToTurn) / Math.max(physics.turnRate, 0.001)
      + speed / physics.reverseAcceleration;

    // If you want to end up facing a specific direction, add the extra
    // turning time.
    if (direction) {
      const dirLen = Math.hypot(direction.x, direction.y);
      if (dirLen > 0) {
        const dirX = direction.x / dirLen;
        const dirY = direction.y / dirLen;
        // Time to turn from facing backwards to target:
        const degreesFromBackwards = TO_DEG * Math.acos(
          Math.max(-1, Math.min(1, dirX * -velUnitX + dirY * -velUnitY)));
        forwardTime += degreesFromBackwards / Math.max(physics.turnRate, 0.001);
        // Time to turn from facing forwards to target:
        const degreesFromForward = TO_DEG * Math.acos(
          Math.max(-1, Math.min(1, dirX * unitX + dirY * unitY)));
        reverseTime += degreesFromForward / Math.max(physics.turnRate, 0.001);
      }
    }

    if (reverseTime < forwardTime) {
      const turn = turnToward(state, state.vx, state.vy, physics);
      return {
        input: { thrust: false, reverse: facingDot > limit, stop: stopFlag, turn },
        done: false,
      };
    }
  }

  const turn = turnToward(state, -state.vx, -state.vy, physics);
  return {
    input: { thrust: facingDot < -limit, reverse: false, stop: stopFlag, turn },
    done: false,
  };
}

// --- landing ----------------------------------------------------------------

// Is the ship over the planet and slow enough to land — the reference's
// Ship::CanLand(): speed < 1.0 units/step, inside the planet's radius, with
// the planet targeted. (The reference also checks the planet's accessibility
// and politics; those are not modeled here — docs/LIMITS.md.)
export function canLand(state: FlightState, physics: ShipPhysics, planetX: number, planetY: number, landRadius: number): boolean {
  if (physics.maxVelocity <= 0) return false;
  const dist = Math.hypot(state.x - planetX, state.y - planetY);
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
  if (!ctx.hasHyperdrive || ctx.jumpSpeed <= 0) {
    return { ready: false, reason: 'No hyperdrive installed' };
  }
  if (!ctx.targetPosition) {
    return { ready: false, reason: 'No jump target selected' };
  }

  // The direction from the current system to the target system (map plane).
  const dirX = ctx.targetPosition.x - ctx.systemPosition.x;
  const dirY = ctx.targetPosition.y - ctx.systemPosition.y;
  const dirLen = Math.hypot(dirX, dirY);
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
  } else if (speed > ctx.jumpSpeed) {
    return { ready: false, reason: 'Slow below the hyperdrive jump speed to warp' };
  }

  // Figure out if we're within one turn step of facing this system.
  const facing = directionUnit(state.facing);
  const left = dirUnitX * facing.y - dirUnitY * facing.x < 0;
  const turnedFacing = wrapDegrees(state.facing + physics.turnRate * (left ? 1 : -1));
  const turned = directionUnit(turnedFacing);
  const stillLeft = dirUnitX * turned.y - dirUnitY * turned.x < 0;
  // The reference compares quantized Angle values; a degree difference below
  // half an angle step (360/65536) counts as the same angle.
  const targetAngle = angleOf({ x: dirUnitX, y: dirUnitY });
  let delta = wrapDegrees(turnedFacing - targetAngle);
  if (delta < 0) delta = -delta;
  if (left === stillLeft && delta > 0.003) {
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
  if (!ctx.hasHyperdrive || ctx.jumpSpeed <= 0 || !ctx.targetPosition) {
    return { ...NO_INPUT };
  }

  // The direction to the target system (map plane), unnormalized.
  const dirX = ctx.targetPosition.x - ctx.systemPosition.x;
  const dirY = ctx.targetPosition.y - ctx.systemPosition.y;
  const dirLen = Math.hypot(dirX, dirY);
  if (dirLen === 0) return { ...NO_INPUT };
  const dirUnitX = dirX / dirLen;
  const dirUnitY = dirY / dirLen;

  const departure = Math.max(ctx.departureDistance, 0);
  // The reference adds a safety offset to the squared departure distance for
  // the approach, then moves to a point just outside it.
  const squaredDeparture = departure * departure + SAFETY_OFFSET;
  if (state.x * state.x + state.y * state.y < squaredDeparture) {
    // Inside the departure distance — move to the closest point outside it.
    const pointX = dirUnitX * (departure + SAFETY_OFFSET);
    const pointY = dirUnitY * (departure + SAFETY_OFFSET);
    return flyTo(state, physics, pointX, pointY, 0, 0).input;
  }

  if (ctx.scramThreshold > 0) {
    // Need to maneuver; the deviation from the jump direction must come
    // within the scram threshold.
    const normalX = -dirUnitY;
    const normalY = dirUnitX;
    const deviation = state.vx * normalX + state.vy * normalY;
    if (Math.abs(deviation) > ctx.scramThreshold) {
      const facing = directionUnit(state.facing);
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
export const HYPERSPACE_EXIT_DISTANCE =
  (HYPERSPACE_ENTRY_STEPS * HYPERSPACE_ENTRY_STEPS) * 0.5 * HYPERSPACE_ACCEL + 1000.0;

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

// The reference's exit position: the ship leaves hyperspace HYPERSPACE_EXIT_
// DISTANCE away from the target point, on the side opposite its facing, so it
// decelerates toward the target.
export function hyperspaceExitPosition(
  targetX: number,
  targetY: number,
  facingDeg: number,
): { x: number; y: number } {
  const facing = directionUnit(facingDeg);
  return {
    x: targetX - HYPERSPACE_EXIT_DISTANCE * facing.x,
    y: targetY - HYPERSPACE_EXIT_DISTANCE * facing.y,
  };
}

export function distanceToPlanet(state: FlightState, planetX: number, planetY: number): number {
  return Math.hypot(state.x - planetX, state.y - planetY);
}