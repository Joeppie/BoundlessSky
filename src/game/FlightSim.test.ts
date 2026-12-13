import { describe, expect, it } from 'vitest';
import {
  makeShipPhysics,
  createFlightState,
  stepFlight,
  speedOf,
  canLand,
  flyTo,
  stopCommand,
  reverseKeyCommand,
  isReadyToJump,
  prepareForHyperspace,
  angleOf,
  angleToSteps,
  facingUnit,
  llround,
  degreesToSteps,
  stepsToDegrees,
  hyperspaceExitVelocity,
  hyperspaceExitPosition,
  extraHyperArrivalDistance,
  hyperspaceExit,
  HYPERSPACE_EXIT_DISTANCE,
  NO_INPUT,
  type PhysicsInputs,
  type JumpContext,
} from './FlightSim.ts';
import { parseData } from '../data/DataParser.ts';
import { parseSystem, type System } from './System.ts';

// A minimal system for the arrival-distance tests (SPEC-0005): the functions
// under test read only the system's `arrival` / `habitable` fields.
function testSystem(lines: string[] = []): System {
  const root = parseData(`system "Test"\n${lines.map(l => `\t${l}\n`).join('')}`);
  return parseSystem(root.children[0]!);
}

// Physics mirror the Shuttle's real values from ships.txt + the installed
// outfits (1× X2700 Ion Thruster: thrust 24.075, mass 27; 1× X2200 Ion
// Steering: turn 552, mass 20; plus fuel cell 20, battery 10, shield
// generator 15, hyperdrive 20). Base mass 80 + outfits 112 = 192 empty
// (0 cargo). Drag 1.8 from the ship's attributes.
const baseInputs: PhysicsInputs = {
  emptyMass: 192,
  drag: 1.8,
  thrust: 24.075,
  reverseThrust: 0,
  turn: 552,
  accelerationMult: 1,
  turnMult: 1,
  inertiaReduction: 1,
  dragReduction: 1,
};
const physics = makeShipPhysics(baseInputs);

describe('ShipPhysics (the reference derivation chain)', () => {
  it('derives the reference formulas from the real data', () => {
    // InertialMass = Mass / inertiaReduction
    expect(physics.mass).toBeCloseTo(192, 6);
    // max velocity = thrust / min(drag, inertialMass)
    expect(physics.maxVelocity).toBeCloseTo(24.075 / 1.8, 3);
    // Acceleration = thrust / mass × accelerationMult (units per step^2)
    expect(physics.acceleration).toBeCloseTo(24.075 / 192, 6);
    // Turn rate = turn / mass × turnMult (degrees per step)
    expect(physics.turnRate).toBeCloseTo(552 / 192, 6);
    // Drag force = (drag / dragReduction) / mass, clamped to 1
    expect(physics.dragForce).toBeCloseTo(1.8 / 192, 6);
    expect(physics.accelerationMult).toBe(1);
  });

  it('applies the inertia reduction (Ship::InertialMass)', () => {
    const reduced = makeShipPhysics({ ...baseInputs, inertiaReduction: 2 });
    // The inertial mass halves — acceleration and turn rate double.
    expect(reduced.mass).toBeCloseTo(96, 6);
    expect(reduced.acceleration).toBeCloseTo(2 * physics.acceleration, 6);
    expect(reduced.turnRate).toBeCloseTo(2 * physics.turnRate, 6);
    // Drag below the mass keeps the top speed (thrust / min(drag, mass)).
    expect(reduced.maxVelocity).toBeCloseTo(physics.maxVelocity, 6);
  });

  it('applies the acceleration multiplier without changing the top speed', () => {
    const boosted = makeShipPhysics({ ...baseInputs, accelerationMult: 1.5 });
    expect(boosted.acceleration).toBeCloseTo(1.5 * physics.acceleration, 6);
    // The reference scales the drag term by the same multiplier, so the
    // terminal velocity is unchanged.
    expect(boosted.maxVelocity).toBeCloseTo(physics.maxVelocity, 6);
    const state = createFlightState(0, 0, 0);
    for (let i = 0; i < 2000; i += 1) {
      stepFlight(state, { ...NO_INPUT, thrust: true }, boosted);
    }
    expect(state.speed).toBeCloseTo(physics.maxVelocity, 1);
  });

  it('applies the turn multiplier (Ship::TurnRate)', () => {
    const turned = makeShipPhysics({ ...baseInputs, turnMult: 2 });
    expect(turned.turnRate).toBeCloseTo(2 * physics.turnRate, 6);
  });

  it('applies the drag reduction (Ship::DragForce / Drag)', () => {
    const reduced = makeShipPhysics({ ...baseInputs, dragReduction: 0.5 });
    // Effective drag doubles: 3.6 — still below the mass, so the top speed
    // halves and the drag force doubles.
    expect(reduced.dragForce).toBeCloseTo(3.6 / 192, 6);
    expect(reduced.maxVelocity).toBeCloseTo(24.075 / 3.6, 6);
  });

  it('clamps the drag force at 1 when drag exceeds the mass', () => {
    const heavy = makeShipPhysics({ ...baseInputs, emptyMass: 1, drag: 50 });
    expect(heavy.dragForce).toBe(1);
    // Drag() = min(drag, mass) — the top speed is thrust / mass.
    expect(heavy.maxVelocity).toBeCloseTo(24.075 / 1, 6);
  });
});

describe('stepFlight', () => {
  it('thrust accelerates the ship along its facing (clock orientation)', () => {
    const state = createFlightState(0, 0, 0); // facing up
    for (let i = 0; i < 30; i += 1) {
      stepFlight(state, { ...NO_INPUT, thrust: true }, physics);
    }
    // Facing up means the velocity points up (negative y, clock orientation).
    expect(state.vy).toBeLessThan(0);
    expect(state.vx).toBeCloseTo(0, 3);
    expect(state.speed).toBeGreaterThan(0);
  });

  it('momentum remains while coasting — no drag is applied when not thrusting', () => {
    const state = createFlightState(0, 0, 0);
    for (let i = 0; i < 100; i += 1) {
      stepFlight(state, { ...NO_INPUT, thrust: true }, physics);
    }
    const speedAfterThrust = state.speed;
    expect(speedAfterThrust).toBeGreaterThan(5);
    for (let i = 0; i < 60; i += 1) {
      stepFlight(state, NO_INPUT, physics);
    }
    expect(state.speed).toBeCloseTo(speedAfterThrust, 6);
  });

  it('converges to the reference max velocity under full thrust', () => {
    const state = createFlightState(0, 0, 0);
    for (let i = 0; i < 400; i += 1) {
      stepFlight(state, { ...NO_INPUT, thrust: true }, physics);
    }
    expect(state.speed).toBeGreaterThan(0.9 * physics.maxVelocity);
    expect(speedOf(state)).toBeLessThanOrEqual(physics.maxVelocity + 0.05);
  });

  it('turning applies before thrust at the real turn rate', () => {
    const state = createFlightState(0, 0, 0);
    stepFlight(state, { ...NO_INPUT, turn: 1 }, physics);
    // The Shuttle's turn rate 2.875°/step is 523.3778 angle steps — the
    // reference's llround (Angle.cpp:79-86) lands the delta on 523 whole
    // steps, not the continuous 523.3778.
    expect(state.facing).toBe(523);
    stepFlight(state, { ...NO_INPUT, turn: -1 }, physics);
    expect(state.facing).toBe(0);
  });

  it('reverse thrust is ignored when the ship has no reverse capability', () => {
    const state = createFlightState(0, 0, 0);
    for (let i = 0; i < 30; i += 1) {
      stepFlight(state, { ...NO_INPUT, thrust: true }, physics);
    }
    const before = state.speed;
    stepFlight(state, { ...NO_INPUT, reverse: true }, physics);
    expect(state.speed).toBeCloseTo(before, 6); // no reverse thruster — coasts
  });

  it('an installed reverse thruster decelerates backward', () => {
    const reversePhysics = makeShipPhysics({ ...baseInputs, reverseThrust: 20 });
    const state = createFlightState(0, 0, 0);
    stepFlight(state, { ...NO_INPUT, reverse: true }, reversePhysics);
    expect(state.speed).toBeGreaterThan(0);
    // Moving backward along the facing — up is facing 0°, so velocity is +y (down).
    expect(state.vy).toBeGreaterThan(0);
  });

  it('the STOP fudge produces a full stop along the facing direction', () => {
    // Moving right at 0.05 units/step (very slow), facing anti-velocity
    // (270° = facing left) — one frame of acceleration is large enough to
    // stop the ship, so the reference fudge applies and the ship stops dead.
    const state = createFlightState(0, 0, 270);
    state.vx = 0.05;
    state.vy = 0;
    state.speed = speedOf(state);
    stepFlight(state, { ...NO_INPUT, stop: true, thrust: true }, physics);
    expect(state.speed).toBeCloseTo(0, 3);
  });
});

// The reference represents facing as an int32 angle in [0, 65536) steps
// (Angle.h:74-78): every turn delta is rounded to whole steps with llround
// (Angle.cpp:33-35, 79-86; Body.cpp:166-168), wrapping is a bit mask
// (Angle.cpp:107-112), and unit vectors come from the lookup table at the
// stepped angle (Angle.cpp:38-54, 156-159; Ship.cpp:5591). These tests pin
// that quantization — the divergence the A/B in docs/PARITY-INVENTORY.md #10
// measured (≤0.82° facing per 300-step sustained turn).
describe('angle quantization (the reference int32 Angle)', () => {
  it('rounds turn deltas with llround semantics — halves away from zero', () => {
    // C's llround (Angle.cpp:80), not JS Math.round: Math.round rounds
    // halves toward +Infinity (Math.round(-0.5) is -0), llround rounds them
    // away from zero (llround(-0.5) is -1).
    expect(llround(0.5)).toBe(1);
    expect(llround(1.5)).toBe(2);
    expect(llround(2.5)).toBe(3);
    expect(llround(-0.5)).toBe(-1);
    expect(llround(-1.5)).toBe(-2);
    expect(llround(-2.5)).toBe(-3);
    expect(llround(0.4)).toBe(0);
    expect(llround(-2.3)).toBe(-2);
  });

  it('a sustained turn lands on whole angle steps — the measured bias is gone', () => {
    const state = createFlightState(0, 0, 0);
    const turnInput = { ...NO_INPUT, turn: 1 };
    for (let i = 0; i < 300; i += 1) {
      stepFlight(state, turnInput, physics);
    }
    // Shuttle: turnRate 2.875°/step × 65536/360 = 523.3778 steps — the
    // reference rounds every step's delta to 523 whole steps; 300 × 523 =
    // 156900, masked into [0, 65536) → 25828.
    expect(state.facing).toBe(25828);
    expect(Number.isInteger(state.facing)).toBe(true);
    // The continuous double accumulated the 0.3778-step remainder every
    // step — the measured +0.62° bias over 300 steps (PARITY-INVENTORY #10,
    // Shuttle full turn). The quantized facing is 141.877°, not the
    // continuous 142.5° (300 × 2.875 wrapped).
    const degrees = stepsToDegrees(state.facing);
    expect(degrees).toBeCloseTo(141.877, 3);
    expect(Math.abs(degrees - 142.5)).toBeGreaterThan(0.6);
  });

  it('wraps a negative turn into [0, 65536) (Angle.cpp:107-112)', () => {
    const state = createFlightState(0, 0, 0);
    stepFlight(state, { ...NO_INPUT, turn: -1 }, physics);
    // (0 − 523) & 65535 = 65013 — the mask keeps the facing in range.
    expect(state.facing).toBe(65013);
    expect(stepsToDegrees(state.facing)).toBeCloseTo(-2.8728, 3);
  });

  it('reads unit vectors from the stepped angle (the reference table)', () => {
    // Angle.cpp:38-54 — unitCache[i] = (sin(i × 2π/65536), -cos(i × 2π/65536)),
    // screen coordinates, clock orientation.
    const up = facingUnit(0);
    expect(up.x).toBe(0);
    expect(up.y).toBe(-1);
    // 90° = 16384 steps — pointing right; sin(π/2) is exactly 1.
    const right = facingUnit(16384);
    expect(right.x).toBe(1);
    expect(right.y).toBe(-Math.cos(Math.PI / 2));
    // An arbitrary stepped angle: the table entry equals the formula's value
    // bit for bit (the table is built with the same expression once).
    const step = 523; // one Shuttle turn step
    const u = facingUnit(step);
    const radians = step * (Math.PI / 32768);
    expect(u.x).toBe(Math.sin(radians));
    expect(u.y).toBe(-Math.cos(radians));
  });

  it('converts facing across the degree boundary (Angle.cpp:79-86, 164-170)', () => {
    // Whole degrees quantize exactly: 270° = 49152 steps.
    expect(degreesToSteps(270)).toBe(49152);
    // Degrees() returns [-180, 180) (Angle.cpp:164-170) — 49152 steps come
    // back as -90°, the same direction.
    expect(stepsToDegrees(49152)).toBeCloseTo(-90, 9);
    expect(stepsToDegrees(32768)).toBeCloseTo(-180, 9);
    expect(stepsToDegrees(0)).toBe(0);
    // createFlightState quantizes its degree input like Angle(double).
    const state = createFlightState(0, 0, 270);
    expect(state.facing).toBe(49152);
  });

  it('cancels FORWARD and BACK commanded together (Ship.cpp:5573)', () => {
    const reversePhysics = makeShipPhysics({ ...baseInputs, reverseThrust: 20 });
    // Both commands: thrustCommand = Has(FORWARD) − Has(BACK) = 0 — the
    // ship coasts; nothing accelerates, so no drag is applied either.
    const both = createFlightState(0, 0, 0);
    both.vx = 3;
    both.vy = 4;
    both.speed = speedOf(both);
    stepFlight(both, { ...NO_INPUT, thrust: true, reverse: true }, reversePhysics);
    expect(both.vx).toBe(3);
    expect(both.vy).toBe(4);
    // Forward alone accelerates along the facing (up = −y); reverse alone
    // accelerates backwards (+y).
    const forward = createFlightState(0, 0, 0);
    stepFlight(forward, { ...NO_INPUT, thrust: true }, reversePhysics);
    expect(forward.vy).toBeLessThan(0);
    const reverse = createFlightState(0, 0, 0);
    stepFlight(reverse, { ...NO_INPUT, reverse: true }, reversePhysics);
    expect(reverse.vy).toBeGreaterThan(0);
  });
});

describe('canLand', () => {
  it('requires being within the planet radius and slow (< 1 u/step)', () => {
    const planetX = 513.86;
    const planetY = 0;
    const radius = 90;
    const stopped = createFlightState(planetX, planetY, 0);
    expect(canLand(stopped, physics, planetX, planetY, radius)).toBe(true);

    const far = createFlightState(planetX + radius + 1, planetY, 0);
    expect(canLand(far, physics, planetX, planetY, radius)).toBe(false);

    const fast = createFlightState(planetX, planetY, 0);
    fast.vx = 2; // speed 2 u/step — too fast to land
    fast.speed = 2;
    expect(canLand(fast, physics, planetX, planetY, radius)).toBe(false);
  });
});

describe('isReadyToJump (the reference Ship::IsReadyToJump)', () => {
  const systemPosition = { x: -535, y: 273 };
  const targetPosition = { x: 100, y: 100 };
  function context(overrides: Partial<JumpContext> = {}): JumpContext {
    const state = createFlightState(2000, 0, 0);
    return {
      state,
      physics,
      hasHyperdrive: true,
      jumpSpeed: 0.2,
      scramThreshold: 0,
      systemPosition,
      targetPosition,
      departureDistance: 0,
      ...overrides,
    };
  }

  it('is ready when slow, outside the departure distance and facing the target', () => {
    // Face the target system's direction from the ship's position.
    const dir = { x: targetPosition.x - systemPosition.x, y: targetPosition.y - systemPosition.y };
    const ctx = context({ state: createFlightState(2000, 0, angleOf(dir)) });
    const result = isReadyToJump(ctx);
    expect(result.ready).toBe(true);
    expect(result.reason).toBe('');
  });

  it('requires the jump speed', () => {
    const fast = createFlightState(2000, 0, 0);
    fast.vx = 20;
    fast.speed = 20;
    const result = isReadyToJump(context({ state: fast }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe('Slow below the hyperdrive jump speed to warp');
  });

  it('requires a hyperdrive', () => {
    const result = isReadyToJump(context({ hasHyperdrive: false }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe('No hyperdrive installed');
  });

  it('a scram-drive ship gates on the deviation, not a jump speed it never states', () => {
    // The Scram Drive states no "jump speed" (human/outfits.txt:209-220 —
    // "scram drive" .2, "hyperdrive" 1): the reference gates it on the
    // deviation from the jump direction (Ship.cpp:3118-3122), and the old
    // jumpSpeed <= 0 guard locked every scram hull out of jumping.
    const dir = { x: targetPosition.x - systemPosition.x, y: targetPosition.y - systemPosition.y };
    const dirLen = Math.hypot(dir.x, dir.y);
    // Aligned with the jump direction (any speed — the deviation gate, not
    // a speed gate): ready.
    const aligned = createFlightState(2000, 0, angleOf(dir));
    aligned.vx = (dir.x / dirLen) * 10;
    aligned.vy = (dir.y / dirLen) * 10;
    aligned.speed = 10;
    const ready = isReadyToJump(context({ state: aligned, jumpSpeed: 0, scramThreshold: 0.2 }));
    expect(ready.ready).toBe(true);
    // Across the jump direction beyond the threshold: not ready.
    const across = createFlightState(2000, 0, 0);
    across.vx = (-dir.y / dirLen) * 10;
    across.vy = (dir.x / dirLen) * 10;
    across.speed = 10;
    const off = isReadyToJump(context({ state: across, jumpSpeed: 0, scramThreshold: 0.2 }));
    expect(off.ready).toBe(false);
    expect(off.reason).toBe('Off course for the jump — align with the target system');
  });

  it('requires a jump target', () => {
    const result = isReadyToJump(context({ targetPosition: null }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe('No jump target selected');
  });

  it('requires being outside the departure distance', () => {
    const result = isReadyToJump(context({ departureDistance: 3000 }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe('Too close to the system center to jump');
  });

  it('checks the facing within one turn step of the target direction', () => {
    // Facing away from the target — one turn step does not flip the side.
    const dir = { x: targetPosition.x - systemPosition.x, y: targetPosition.y - systemPosition.y };
    const away = createFlightState(2000, 0, angleOf(dir) + 180);
    const result = isReadyToJump(context({ state: away }));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe('Point at the target system to jump');
  });

  it('compares the turned facing to the target as whole angle steps', () => {
    // Ship.cpp:3130-3137: `angle + TurnRate() * (left - !left)` — the
    // implicit Angle(double) rounds the turn rate to whole steps — then
    // `turned != Angle(direction)` is an integer comparison.
    const dir = { x: targetPosition.x - systemPosition.x, y: targetPosition.y - systemPosition.y };
    const targetSteps = angleToSteps(dir);
    const turnStep = llround(physics.turnRate * (65536 / 360));
    expect(turnStep).toBe(523); // the Shuttle's one-step turn, quantized
    // One turn step past the target: the reference's quantized turn lands
    // exactly back on the target's steps → still ready.
    const past = createFlightState(2000, 0, 0);
    past.facing = (targetSteps + turnStep) & 65535;
    expect(isReadyToJump(context({ state: past })).ready).toBe(true);
    // One step further: the turned angle misses the target's steps and the
    // side did not flip → not ready.
    const further = createFlightState(2000, 0, 0);
    further.facing = (targetSteps + turnStep + 1) & 65535;
    const miss = isReadyToJump(context({ state: further }));
    expect(miss.ready).toBe(false);
    expect(miss.reason).toBe('Point at the target system to jump');
  });

  it('checks the scram deviation instead of the speed when a scram drive is installed', () => {
    // The ship moves fast but exactly along the jump direction: a scram drive
    // accepts it (the reference's else-if skips the speed gate).
    const dir = { x: targetPosition.x - systemPosition.x, y: targetPosition.y - systemPosition.y };
    const dirLen = Math.hypot(dir.x, dir.y);
    const state = createFlightState(2000, 0, angleOf(dir));
    state.vx = (dir.x / dirLen) * 20;
    state.vy = (dir.y / dirLen) * 20;
    state.speed = 20;
    const aligned = isReadyToJump(context({ state, scramThreshold: 5 }));
    expect(aligned.ready).toBe(true);

    // Moving across the jump direction beyond the threshold — not ready.
    const across = createFlightState(2000, 0, 0);
    across.vx = 20;
    across.vy = 0;
    across.speed = 20;
    const offCourse = isReadyToJump(context({ state: across, scramThreshold: 5 }));
    expect(offCourse.ready).toBe(false);
    expect(offCourse.reason).toBe('Off course for the jump — align with the target system');
  });
});

describe('prepareForHyperspace (the reference AI::PrepareForHyperspace)', () => {
  const systemPosition = { x: 0, y: 0 };
  const targetPosition = { x: 0, y: 1000 };
  function context(overrides: Partial<JumpContext> = {}): JumpContext {
    return {
      state: createFlightState(2000, 0, 0),
      physics,
      hasHyperdrive: true,
      jumpSpeed: 0.2,
      scramThreshold: 0,
      systemPosition,
      targetPosition,
      departureDistance: 0,
      ...overrides,
    };
  }

  it('moves to the departure point when inside the departure distance', () => {
    // Inside the departure distance: the autopilot heads for the closest
    // point outside it — radially outward from the ship's own position
    // (AI.cpp:2759: ship.Position().Unit()), not toward the target system.
    // The ship at (500, 0) facing up (0°), the target above: the radial
    // point (1001, 0) lies to the right — the ship must turn, not thrust
    // toward the target direction it already faces.
    const ctx = context({ state: createFlightState(500, 0, 0), departureDistance: 1000 });
    const input = prepareForHyperspace(ctx);
    expect(input.turn).not.toBe(0);
    // At the center the position's Unit() is (1, 0) (Point.cpp:324-345) —
    // the point lies to the right of an up-facing ship: it turns there too.
    const centered = prepareForHyperspace(
      context({ state: createFlightState(0, 0, 0), departureDistance: 1000 }),
    );
    expect(centered.turn).not.toBe(0);
  });

  it('stops at the jump speed when outside it and too fast', () => {
    const fast = createFlightState(2000, 0, 0);
    fast.vx = 0;
    fast.vy = -5; // moving up, away from the speed gate
    fast.speed = 5;
    const input = prepareForHyperspace(context({ state: fast }));
    // The Stop order: turn (toward -velocity) and/or thrust — never plain coast.
    expect(input.turn !== 0 || input.thrust || input.stop).toBe(true);
  });
});

describe('flyTo (the reference AI::MoveTo)', () => {
  it('drives the ship toward a point, and reports done when arrived', () => {
    const state = createFlightState(0, 0, 0);
    const targetX = 0;
    const targetY = 400; // straight down
    let done = false;
    for (let i = 0; i < 2000 && !done; i += 1) {
      const result = flyTo(state, physics, targetX, targetY, 10, 0.1);
      done = result.done;
      stepFlight(state, result.input, physics);
    }
    expect(done).toBe(true);
    const dist = Math.hypot(targetX - state.x, targetY - state.y);
    expect(dist).toBeLessThan(20);
  });

  it('arrives at the planet: radius = planet radius, slow = 1.0', () => {
    const state = createFlightState(0, 0, 0);
    let done = false;
    for (let i = 0; i < 4000 && !done; i += 1) {
      const result = flyTo(state, physics, 513.86, 0, 90, 1.0);
      done = result.done;
      stepFlight(state, result.input, physics);
    }
    expect(done).toBe(true);
    const dist = Math.hypot(513.86 - state.x, 0 - state.y);
    expect(dist).toBeLessThan(100);
  });

  it('a cruise fraction caps the approach speed (SPEC-0038)', () => {
    // The fraction scales the thrust ceiling: the capped ship converges at
    // its fraction of top speed (one step of thrust overshoots the ceiling;
    // coasting carries it no further), the default keeps the reference's
    // rush. The read is the cruise max over the flight — the ship arrives
    // and decelerates by the end, and the arrival speed is not the cruise.
    const ceiling = physics.maxVelocity * 0.45;
    const capped = createFlightState(0, 0, 0);
    let cappedMax = 0;
    for (let i = 0; i < 900; i += 1) {
      const result = flyTo(capped, physics, 0, 4000, 10, 1.0, 0.45);
      if (result.done) break;
      stepFlight(capped, result.input, physics);
      cappedMax = Math.max(cappedMax, capped.speed);
    }
    expect(cappedMax).toBeGreaterThan(ceiling * 0.85);
    expect(cappedMax).toBeLessThan(ceiling * 1.15);
    const full = createFlightState(0, 0, 0);
    let fullMax = 0;
    for (let i = 0; i < 900; i += 1) {
      const result = flyTo(full, physics, 0, 4000, 10, 1.0);
      if (result.done) break;
      stepFlight(full, result.input, physics);
      fullMax = Math.max(fullMax, full.speed);
    }
    expect(fullMax).toBeGreaterThan(cappedMax * 1.5);
  });
});

describe('stopCommand (the reference AI::Stop)', () => {
  it('halts a coasting ship (and returns the stop command each step)', () => {
    const state = createFlightState(0, 0, 0);
    state.vx = 5;
    state.vy = 0;
    state.speed = 5;
    for (let i = 0; i < 400; i += 1) {
      const result = stopCommand(state, physics);
      stepFlight(state, result.input, physics);
      if (result.done) break;
    }
    expect(state.speed).toBeLessThan(0.01);
  });

  it('reports done at the requested max speed without the STOP flag', () => {
    const state = createFlightState(0, 0, 0);
    state.vx = 0.1;
    state.vy = 0;
    state.speed = 0.1;
    // A jump-speed stop (maxSpeed 0.2): already slow enough — done, and no
    // STOP flag (the reference only sets Command::STOP for a full stop).
    const result = stopCommand(state, physics, 0.2);
    expect(result.done).toBe(true);
    expect(result.input.stop).toBe(false);

    // A full stop at the same speed: not done, and the STOP flag is set.
    const full = stopCommand(state, physics);
    expect(full.done).toBe(false);
    expect(full.input.stop).toBe(true);
  });

  // Issue #43 / SPEC-0022 — the idle-gate freeze. The reference's two fudges
  // disagree: TurnToward's close window (precision 0.9999) zeroes the turn
  // within arccos(√0.9999) ≈ 0.573° of retrograde, while the limit gate
  // withholds the thrust until the alignment is tighter — and at low speed
  // the limit climbs toward 1, below the close window's bound. The velocity
  // weathervanes into the gap band as the deceleration crosses the
  // facing-parallel component through zero (the perpendicular one survives —
  // only dragForce decays it). There the reference's command is idle — no
  // turn, no thrust, no drag — and the ship coasts forever. The port's
  // override commands the thrust where the reference idles; the STOP fudge
  // (Ship.cpp:5626) then cancels the facing-parallel velocity.

  // The Hauler's recorded aggregates (ShipSpeedAnchors RECORDED_AGGREGATES):
  // a ship WITH reverse thrusters, for the reverse path's own idle gate.
  const haulerPhysics = makeShipPhysics({
    ...baseInputs,
    emptyMass: 822.8,
    drag: 9.8,
    thrust: 38.85,
    reverseThrust: 21.75,
    turn: 1699.5,
  });

  // A state at speed `speed` along 0° (up), facing `facingDeg`.
  function stateAt(speed: number, facingDeg: number) {
    const state = createFlightState(0, 0, facingDeg);
    state.vx = 0;
    state.vy = -speed;
    state.speed = speed;
    return state;
  }

  // The stop autopilot loop (FlightScreen.commandInput's stop branch) run to
  // done or the budget.
  function runStop(state: ReturnType<typeof createFlightState>, phys = physics, budget = 5000): boolean {
    for (let i = 0; i < budget; i += 1) {
      const result = stopCommand(state, phys);
      if (result.done) return true;
      stepFlight(state, result.input, phys);
    }
    return false;
  }

  it('completes the traced freeze geometry — the e2e hang (REQ-0022.1)', () => {
    // The 2026-12-09 trace: takeoff at heading 0, thrust held 100 steps
    // (grace lift), Stop order. The deceleration landed the ship at 0.0083
    // u/step facing 0.4° off retrograde — inside the close window (turn 0),
    // outside the limit gate (no thrust): the reference freezes; pre-fix the
    // port hung identically (the 60-run instrumented e2e batch hit it twice).
    const state = createFlightState(0, 0, 0);
    state.vx = 0;
    state.vy = -1;
    state.speed = 1;
    for (let i = 0; i < 100; i += 1) {
      stepFlight(state, { thrust: true, reverse: false, stop: false, turn: 0 }, physics);
    }
    expect(runStop(state)).toBe(true);
    expect(speedOf(state)).toBeLessThanOrEqual(0.001);
  });

  it('commands the thrust where the reference idles (REQ-0022.1)', () => {
    // The freeze geometry directly: speed 0.0083, facing 0.4° off
    // retrograde — |facingDot| = 0.99998 ≥ 0.99995 (close: turn 0) but below
    // the limit (≈ 1.0 at this speed: gate withheld).
    const state = stateAt(0.008258, 179.6);
    const result = stopCommand(state, physics);
    expect(result.done).toBe(false);
    expect(result.input.turn).toBe(0);
    // The reference's command here is idle (no turn, no thrust) — the port
    // thrusts anyway, and the STOP fudge stays on for the full stop.
    expect(result.input.thrust).toBe(true);
    expect(result.input.stop).toBe(true);
    // ...and the override completes the stop through the fudge: two steps.
    expect(runStop(state, physics, 10)).toBe(true);
  });

  it('commands the reverse where the reverse path idles (REQ-0022.1)', () => {
    // The same disagreement on the reverse-thruster path (the Hauler): the
    // ship faces along its velocity within the close window, the limit gate
    // withholds the reverse — the reference's command is idle.
    const state = stateAt(0.008258, 0.4);
    const result = stopCommand(state, haulerPhysics);
    expect(result.done).toBe(false);
    expect(result.input.turn).toBe(0);
    expect(result.input.reverse).toBe(true);
    expect(runStop(state, haulerPhysics, 500)).toBe(true);
  });

  it('no (speed, facing) state hangs — the grid scan (REQ-0022.2)', () => {
    // The scan that found the bug hung 102 of 468 takeoff-flow states and
    // 22 of 644 grid cells (speeds across the freeze band, angles at every
    // 5°). After the fix every cell completes within the budget — on the
    // Shuttle (forward path) and the Hauler (reverse path included).
    const speeds = [0.0015, 0.005, 0.01, 0.02, 0.04, 0.06, 0.079, 0.1, 0.125, 0.2, 0.5, 1, 2, 5, 10, 13.375];
    const hung: string[] = [];
    for (const phys of [physics, haulerPhysics]) {
      for (const speed of speeds) {
        for (let facingDeg = 0; facingDeg < 360; facingDeg += 5) {
          if (!runStop(stateAt(speed, facingDeg), phys)) {
            hung.push(`speed=${speed} facing=${facingDeg}`);
          }
        }
      }
    }
    expect(hung, `hung states: ${hung.slice(0, 10).join(', ')}`).toEqual([]);
  });

  it('keeps the reference command on the partial stop (REQ-0022.3)', () => {
    // maxSpeed > 0 (the jump approach): the override is off — the reference
    // idles there and so does the port (the fudge is off with it: the
    // thrust would overshoot the partial-stop threshold).
    const state = stateAt(0.003, 179.6);
    const result = stopCommand(state, physics, 0.002);
    expect(result.done).toBe(false);
    expect(result.input.thrust).toBe(false);
    expect(result.input.stop).toBe(false);
  });

  it('withholds the override where the reference command is not idle (REQ-0022.1, REQ-0022.3)', () => {
    // The override fires only on an IDLE command (turn zeroed AND gate
    // withheld) — a full stop still mid-turn keeps the reference's
    // turn-only command, on both paths. This pin constrains the command
    // shape directly: dropping the turn-zeroed half of the idle
    // condition would thrust/reverse on every full stop.
    // Forward path (the Shuttle has no reverse thrusters): facing 170° —
    // 10° off retrograde, outside the 0.573° close window (turn ≠ 0), the
    // limit gate withholding (facingDot ≈ −0.985 against limit ≈ 1).
    const forward = stateAt(0.008258, 170);
    const fwd = stopCommand(forward, physics);
    expect(fwd.done).toBe(false);
    expect(fwd.input.turn).not.toBe(0);
    expect(fwd.input.thrust).toBe(false);
    // Reverse path (the Hauler — reverseTime < forwardTime): facing 5° —
    // outside the close window toward the velocity (turn ≠ 0), the limit
    // gate withholding the reverse.
    const reverse = stateAt(0.008258, 5);
    const rev = stopCommand(reverse, haulerPhysics);
    expect(rev.done).toBe(false);
    expect(rev.input.turn).not.toBe(0);
    expect(rev.input.reverse).toBe(false);
  });

  it('reverses where the reference gate says so, mid-turn (REQ-0022.3)', () => {
    // The reference's reverse-path gate is its own, override or no
    // override: a Hauler mid-turn toward the velocity at stop speed —
    // the gate (facingDot > limit: 0.985 > 0.891 at speed 0.5) commands
    // the reverse while the turn is still on (turn ≠ 0, so the idle
    // override is off) — exactly as the reference does (AI.cpp:2730).
    const state = stateAt(0.5, 10);
    const result = stopCommand(state, haulerPhysics);
    expect(result.done).toBe(false);
    expect(result.input.turn).not.toBe(0);
    expect(result.input.reverse).toBe(true);
  });
});

describe('hyperspace (the reference DoHyperspaceLogic constants)', () => {
  it('computes the exit velocity with the stoppable-within-1000 refinement', () => {
    // Shuttle: maxVelocity 13.375, acceleration 0.1254, turnRate 2.875.
    // exitV starts at max(2, 13.375); the altV root (stopping within
    // HYPER_D = 1000 including a 150° turn) lowers it.
    const exitV = hyperspaceExitVelocity(physics);
    expect(exitV).toBeGreaterThan(2);
    expect(exitV).toBeLessThan(physics.maxVelocity);
    expect(exitV).toBeCloseTo(10.8, 0);
  });

  it('places the exit HYPERSPACE_EXIT_DISTANCE from the target, opposite the facing', () => {
    // Facing 0° = up (0, -1): the exit point is below the target.
    const pos = hyperspaceExitPosition(100, 200, 0);
    expect(pos.x).toBeCloseTo(100, 6);
    expect(pos.y).toBeCloseTo(200 + HYPERSPACE_EXIT_DISTANCE, 6);
    expect(HYPERSPACE_EXIT_DISTANCE).toBe(11000);
  });

  it('computes the extra arrival distance with the reference precedence (SPEC-0005, REQ-0005.3)', () => {
    // Shipped gamerules: habitable-based on, min 500, max 5000.
    // No explicit arrival line: the habitable distance clamped to [500, 5000].
    expect(extraHyperArrivalDistance(testSystem(), 625)).toBe(625);
    expect(extraHyperArrivalDistance(testSystem(), 13720)).toBe(5000); // clamped to the max
    expect(extraHyperArrivalDistance(testSystem(), 100)).toBe(500); // clamped to the min
    // An explicit `arrival` line wins over the habitable clamp.
    expect(extraHyperArrivalDistance(testSystem(['arrival 800']), 625)).toBe(800);
    // The system-arrival-min gamerule is unset in the shipped data, so it does
    // not raise the floor; the clamp floor (500) does.
  });

  it('exits 11000 + extra from the system center when the extra is non-zero (SPEC-0005, REQ-0005.4/5)', () => {
    // Facing 0° = up (0, -1). A g5-like habitable 625 → extra 625 → the target
    // is the system center (the extra is non-zero), at 11000 + 625 = 11625.
    const exit = hyperspaceExit(testSystem(), 625, { x: 100, y: 200 }, 0);
    expect(exit.x).toBeCloseTo(0, 6);
    expect(exit.y).toBeCloseTo(11625, 6); // center − 11625 × (0, -1)
    // An explicit `arrival 0` makes the extra zero: the target falls back to
    // the arrival planet target, at the base 11000.
    const zero = hyperspaceExit(testSystem(['arrival 0']), 625, { x: 100, y: 200 }, 0);
    expect(zero.x).toBeCloseTo(100, 6);
    expect(zero.y).toBeCloseTo(200 + HYPERSPACE_EXIT_DISTANCE, 6);
  });

  it('honours the arrival gamerules over the shipped defaults (SPEC-0005, REQ-0005.3)', () => {
    // Habitual-based off: no clamp — the extra stays 0 (the planet-target path).
    const off = { habitableBased: false, habitableMin: 500, habitableMax: 5000, systemArrivalMin: null };
    expect(extraHyperArrivalDistance(testSystem(), 625, off)).toBe(0);
    // A system-arrival-min gamerule raises the floor above the clamp.
    const floor = { habitableBased: true, habitableMin: 500, habitableMax: 5000, systemArrivalMin: 1000 };
    expect(extraHyperArrivalDistance(testSystem(), 625, floor)).toBe(1000);
    // …but an explicit arrival distance above the floor still wins.
    expect(extraHyperArrivalDistance(testSystem(['arrival 2000']), 625, floor)).toBe(2000);
    // With the gamerule unset, an explicit arrival distance is returned as-is
    // — even a negative one (the reference reads the raw value; a negative
    // extra would exit closer than the base). This also pins that the unset
    // gamerule does not clamp the distance up to 0.
    expect(extraHyperArrivalDistance(testSystem(['arrival -500']), 625)).toBe(-500);
  });

  it('places the exit opposite a non-axis facing (SPEC-0005)', () => {
    // Facing 90° = right (1, 0): the exit sits `distance` to the left of the
    // target, at the same y. (Facing 0° has facing.x = 0, which would hide an
    // x-axis arithmetic fault.) The argument is angle steps, so 90° converts.
    const pos = hyperspaceExitPosition(100, 200, degreesToSteps(90), 5000);
    expect(pos.x).toBeCloseTo(100 - 5000, 6);
    expect(pos.y).toBeCloseTo(200, 6);
  });
});

describe('reverseKeyCommand (the held reverse key — AI::Stop orientation + the backup latch)', () => {
  // The same Shuttle physics as the suite, plus a ship with a reverse
  // thruster (the "if your ship has a reverse thruster, it should INSTEAD
  // use that" case — reverseThrust 12 → reverseAcceleration 0.0625).
  const physicsRev = makeShipPhysics({ ...baseInputs, reverseThrust: 12 });

  function moving(vx: number, vy: number, facingDeg = 0) {
    const state = createFlightState(0, 0, facingDeg);
    state.vx = vx;
    state.vy = vy;
    state.speed = speedOf(state);
    return state;
  }

  it('runs the AI::Stop orientation while the ship moves — not blind reverse thrust', () => {
    // Moving east, facing north: the stop takes the forward path (turn to
    // retrograde + main engine), so the first step commands a turn, not BACK.
    const state = moving(5, 0);
    const result = reverseKeyCommand(state, physics, false);
    expect(result.smartStopped).toBe(false);
    expect(result.input.reverse).toBe(false);
    expect(result.input.thrust).toBe(false);
    // TurnToward(-velocity): west of north is a left turn (-1).
    expect(result.input.turn).toBeLessThan(0);
    // The STOP flag rides the orientation (AI::Stop's full stop).
    expect(result.input.stop).toBe(true);
    // Run it to the stop: the ship ends at rest and the key latches.
    let latched = result.smartStopped;
    for (let i = 0; i < 600 && !latched; i += 1) {
      const step = reverseKeyCommand(state, physics, latched);
      latched = step.smartStopped;
      if (!latched) stepFlight(state, step.input, physics);
    }
    expect(latched).toBe(true);
    expect(state.speed).toBeLessThan(0.01);
  });

  it('latches into pure reverse thrust at rest — backing up along the facing', () => {
    // At rest the stop is already done: the key reverses immediately.
    const state = moving(0, 0);
    const result = reverseKeyCommand(state, physicsRev, false);
    expect(result.smartStopped).toBe(true);
    expect(result.input.reverse).toBe(true);
    expect(result.input.thrust).toBe(false);
    expect(result.input.turn).toBe(0);
    // The latch holds while the key is held — even with speed on the clock,
    // the command stays pure BACK (no oscillation between stop and reverse).
    const coasting = moving(0, -3);
    const held = reverseKeyCommand(coasting, physicsRev, true);
    expect(held.smartStopped).toBe(true);
    expect(held.input.reverse).toBe(true);
    expect(held.input.thrust).toBe(false);
    // Facing up, the reverse thrust pushes down: the ship backs up.
    for (let i = 0; i < 200; i += 1) stepFlight(coasting, held.input, physicsRev);
    expect(coasting.vy).toBeGreaterThan(0);
  });

  it('uses the reverse thrusters when they are the quicker stop (AI::Stop\'s timing comparison)', () => {
    // Facing along the velocity (prograde): the reverse path needs no turn
    // at all — reverseTime (speed / reverseAcceleration) beats forwardTime
    // (the 180° turn + the stop), so AI::Stop commands BACK right away.
    const state = moving(0, -5);
    const result = reverseKeyCommand(state, physicsRev, false);
    expect(result.smartStopped).toBe(false);
    expect(result.input.reverse).toBe(true);
    expect(result.input.thrust).toBe(false);
    expect(result.input.turn).toBeCloseTo(0, 6);
  });

  it('stops with the forward engine when the ship already faces retrograde', () => {
    // Moving up but facing down: the forward path needs no turn either
    // (degreesToTurn = 0) and beats the reverse path's 180° turn — the
    // reference's own smartness, kept.
    const state = moving(0, -5, 180);
    const result = reverseKeyCommand(state, physicsRev, false);
    expect(result.smartStopped).toBe(false);
    expect(result.input.thrust).toBe(true);
    expect(result.input.reverse).toBe(false);
    expect(result.input.turn).toBeCloseTo(0, 6);
  });
});