import { describe, expect, it } from 'vitest';
import {
  makeShipPhysics,
  createFlightState,
  stepFlight,
  speedOf,
  canLand,
  flyTo,
  stopCommand,
  isReadyToJump,
  prepareForHyperspace,
  angleOf,
  hyperspaceExitVelocity,
  hyperspaceExitPosition,
  HYPERSPACE_EXIT_DISTANCE,
  NO_INPUT,
  type PhysicsInputs,
  type JumpContext,
} from './FlightSim.ts';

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
    expect(state.facing).toBeCloseTo(physics.turnRate, 6);
    stepFlight(state, { ...NO_INPUT, turn: -1 }, physics);
    expect(state.facing).toBeCloseTo(0, 6);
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
    // point outside it (along the jump direction).
    const ctx = context({ state: createFlightState(0, 0, 0), departureDistance: 1000 });
    const input = prepareForHyperspace(ctx);
    // The ship at the center, target above: it must turn toward the target
    // direction (0° = up) — already facing it, so it thrusts.
    expect(input.thrust || input.turn !== 0).toBe(true);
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
});