// The flight model — the reference's movement, reverse-engineered from
// endless-sky/source/Ship.cpp (DoMovement, DragForce, TurnRate, Acceleration),
// endless-sky/source/AI.cpp (MoveTo, StoppingPoint, TurnToward, Stop) and
// endless-sky/source/Body.cpp:
//
//   - One engine step per 1/60 second. Position is integrated per step:
//       position += velocity            velocity is units per step
//   - Angles are in degrees, clock orientation (0 = up, clockwise positive),
//     y pointing down — matching the reference's Angle class.
//   - Turning applies before thrust, at the ship's turn rate (degrees/step).
//   - Thrust accelerates along the facing direction; reverse thrust accelerates
//     backwards along the facing direction.
//   - Drag is applied ONLY while thrusting/reversing, as:
//       dragAcceleration = thrustAcceleration − velocity × dragForce × accelerationMult
//     dragForce = drag / inertialMass, clamped to 1.
//   - The net acceleration is scaled by 0.5 × (1 + dot(thrust̂, draĝ)) so the
//     drag cannot yank the ship into a direction it did not aim for.
//   - The STOP fudge (full stop in facing direction) is applied only when a
//     STOP command is issued and the ship is accelerating.
//   - Position integrates the new velocity at the end of the step.
//   - Coasting (no thrust) applies NO drag — the ship keeps its momentum
//     forever, exactly like the reference. Deceleration comes from the
//     autopilot's stop logic (turn around + thrust, or reverse thrust).
//
// No energy, heat, fuel or AI machinery is modeled (milestone scope); the
// throttle is always full, and all commands use the ship's real data.

import type { Ship } from './Ship.ts';

// --- units ────────────────────────────────────────────────────────────────

const DEG_TO_RAD = Math.PI / 180;
const TO_DEG = 180 / Math.PI;

// Clock orientation, 0 degrees = up (0,-1), increasing clockwise.
export function directionUnit(facingDeg: number): { x: number; y: number } {
  const a = facingDeg * DEG_TO_RAD;
  return { x: Math.sin(a), y: -Math.cos(a) };
}

// --- config ────────────────────────────────────────────────────────────────

export interface ShipPhysics {
  // Inertial mass (base mass + installed outfit mass; 0 cargo) — the
  // reference's InertialMass, before inertia reduction.
  mass: number;
  // accelerationMult from the reference's outfit model (1 = no multiplier).
  accelerationMult: number;
  // Total installed thrust (cache.thrust).
  thrust: number;
  // Total installed reverse thrust (cache.reverseThrust); 0 = no reverse.
  reverseThrust: number;
  // Total installed turn (cache.turn).
  turn: number;
  // Ship drag attribute (before reduction; no drag reduction outfits).
  drag: number;
  // drag / mass, clamped to 1 (the reference's DragForce).
  dragForce: number;
  // Thrust / mass × accelerationMult — units per step² per unit throttle.
  acceleration: number;
  // ReverseThrust / mass × accelerationMult — units per step² per unit throttle.
  reverseAcceleration: number;
  // Turn / mass × accelerationMult — degrees per step per unit throttle...
  // (the reference applies the turn rate un-scaled by accelerationMult).
  turnRate: number;
  // Thrust / min(drag, mass): the reference's MaxVelocity (no afterburner).
  maxVelocity: number;
  // ReverseThrust / min(drag, mass).
  maxReverseVelocity: number;
}

// Derived from the ship data the same way the reference derives them
// (Ship::Acceleration, Ship::TurnRate, Ship::DragForce, Ship::MaxVelocity).
export function makeShipPhysics(ship: Ship, installedThrust: number, installedTurn: number, emptyMass: number, installedReverseThrust = 0): ShipPhysics {
  const mass = Math.max(emptyMass, 1);
  const drag = ship.drag;
  const dragForce = drag >= mass ? 1 : drag / mass;
  // The reference's MaxVelocity: thrust / Drag() where Drag() = min(drag, mass).
  const maxDrag = drag >= mass ? mass : drag;
  const acceleration = installedThrust * 1 / mass;
  const reverseAcceleration = installedReverseThrust / mass;
  const turnRate = installedTurn / mass;
  return {
    mass,
    accelerationMult: 1,
    thrust: installedThrust,
    reverseThrust: installedReverseThrust,
    turn: installedTurn,
    drag,
    dragForce,
    acceleration,
    reverseAcceleration,
    turnRate,
    maxVelocity: maxDrag > 0 && installedThrust > 0 ? installedThrust / maxDrag : 0,
    maxReverseVelocity: maxDrag > 0 && installedReverseThrust > 0 ? installedReverseThrust / maxDrag : 0,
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

// One engine step (1/60 second). Mutates state in place.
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
    // with thrustCommand = -1.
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
// The MOVE_TO order — endless-sky/source/AI.cpp (MoveTo, StoppingPoint,
// TurnToward). Returns the command for one step.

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

  if (dpLen < radius && speed < slow) {
    return { input: { ...NO_INPUT }, done: true };
  }

  // Inside the reference's 20-unit stop zone, the autopilot gives up on
  // moving and starts stopping in place (the reference's >20 boundary).
  if (dpLen <= 20) {
    return { input: stopCommand(state, physics), done: false };
  }

  // Where will this ship actually stop, given its current speed?
  const stopping = stoppingPoint(state, physics);
  const bvX = targetX - stopping.x;
  const bvY = targetY - stopping.y;
  const bvLen = Math.hypot(bvX, bvY);

  // Is the facing direction aligned with the target direction with sufficient precision?
  let tvX = bvX;
  let tvY = bvY;
  const a = state.facing * DEG_TO_RAD;
  const angleUnitX = Math.sin(a);
  const angleUnitY = -Math.cos(a);
  const accUnitX = bvX / (bvLen || 1);
  const accUnitY = bvY / (bvLen || 1);
  const isFacing = (accUnitX * angleUnitX + accUnitY * angleUnitY) > 0.95;

  const command: FlightInput = { thrust: false, reverse: false, stop: false, turn: 0 };

  if (!isFacing || bvLen > radius) {
    command.turn = turnToward(state, tvX, tvY, physics);
  }

  // Drag is not applied when not thrusting — stop thrusting when close to max
  // speed to save energy. Work with a slightly lower maximum velocity.
  const maxVelocity = physics.maxVelocity > 0 ? physics.maxVelocity * 0.99 : 0;
  if (isFacing && (speed <= maxVelocity || speed > 0 && (state.vx / speed) * accUnitX + (state.vy / speed) * accUnitY < 0.95)) {
    command.thrust = true;
  } else if (stopping.shouldReverse) {
    command.turn = turnToward(state, state.vx, state.vy, physics);
    command.reverse = true;
  }

  return { input: command, done: false };
}

// The reference's StoppingPoint — the point at which this ship would stop
// if it now turned around and thrust hard (or used its reverse thruster if
// that is faster).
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

// The reference's TurnToward — the fractional turn command to turn the ship
// toward the given direction.
function turnToward(state: FlightState, vectorX: number, vectorY: number, physics: ShipPhysics): number {
  const vector = { x: vectorX, y: vectorY };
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

// Is the ship slow enough to warp — the reference's IsReadyToJump():
// the ship must not be traveling faster than its jumpSpeed (the hyperdrive's
// "jump speed" attribute, e.g. 0.2 u/step = 12 u/s for the Shuttle).
export function canWarp(state: FlightState, physics: ShipPhysics, jumpSpeed: number): boolean {
  return physics.maxVelocity > 0 && jumpSpeed > 0 && state.speed <= jumpSpeed;
}

// Is the ship over the planet and slow enough to land?
export function canLand(state: FlightState, physics: ShipPhysics, planetX: number, planetY: number, landRadius: number): boolean {
  if (physics.maxVelocity <= 0) return false;
  const dist = Math.hypot(state.x - planetX, state.y - planetY);
  if (dist > landRadius) return false;
  // The reference's CanLand(): speed < 1.0 units/step, inside the planet radius.
  return state.speed < 1.0;
}

// --- helpers ───────────────────────────────────────────────────────────────

export function wrapDegrees(degrees: number): number {
  let d = degrees % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export function distanceToPlanet(state: FlightState, planetX: number, planetY: number): number {
  return Math.hypot(state.x - planetX, state.y - planetY);
}

// --- the stop ─────────────────────────────────────────────────────────────
// The reference's Stop order (AI.cpp: Stop): turn around and thrust forward,
// or — if the ship has a reverse thruster and it is faster — turn toward the
// velocity and reverse. Returns the command for one step; returns an
// all-NO_INPUT command once the ship is stopped.
export function stopCommand(state: FlightState, physics: ShipPhysics): FlightInput {
  const speed = speedOf(state);
  if (speed <= 0.001) {
    return { ...NO_INPUT };
  }

  const a = state.facing * DEG_TO_RAD;
  const unitX = Math.sin(a);
  const unitY = -Math.cos(a);
  const velUnitX = state.vx / speed;
  const velUnitY = state.vy / speed;

  const degreesToTurn = TO_DEG * Math.acos(Math.max(-1, Math.min(1, -(velUnitX * unitX + velUnitY * unitY))));
  const stopTime = speed / Math.max(physics.acceleration, 0.001);
  const forwardTime = degreesToTurn / Math.max(physics.turnRate, 0.001) + stopTime;

  const limit = 0.8 + 0.2 / (1 + stopTime * stopTime * stopTime * 0.001);

  if (physics.reverseThrust > 0 && physics.reverseAcceleration > 0) {
    const reverseTime = (180. - degreesToTurn) / Math.max(physics.turnRate, 0.001)
      + speed / physics.reverseAcceleration;
    if (reverseTime < forwardTime) {
      const turn = turnToward(state, velUnitX, velUnitY, physics);
      const facingDot = velUnitX * unitX + velUnitY * unitY;
      return { thrust: false, reverse: facingDot > limit, stop: true, turn };
    }
  }

  const turn = turnToward(state, -velUnitX, -velUnitY, physics);
  const facingDot = velUnitX * unitX + velUnitY * unitY;
  return {
    thrust: facingDot < -limit,
    reverse: false,
    stop: true,
    turn,
  };
}
