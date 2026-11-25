import { describe, expect, it } from 'vitest';
import {
  makeShipPhysics,
  createFlightState,
  stepFlight,
  speedOf,
  canWarp,
  canLand,
  flyTo,
  stopCommand,
  NO_INPUT,
  type ShipPhysics,
} from './FlightSim.ts';
import type { Ship } from './Ship.ts';

// Physics mirror the Shuttle's real values from ships.txt + the installed
// outfits (1× X2700 Ion Thruster: thrust 24.075, mass 27; 1× X2200 Ion Steering:
// turn 552, mass 20; plus fuel cell 20, battery 10, shield generator 15,
// hyperdrive 20). Base mass 80 + outfits 112 = 192 empty (0 cargo).
const ship = {
  name: 'Shuttle',
  sprite: 'ship/shuttle',
  thumbnail: 'thumbnail/shuttle',
  category: 'Transport',
  cost: 180000,
  shields: 500,
  hull: 600,
  requiredCrew: 1,
  bunks: 6,
  mass: 80,
  drag: 1.8,
  heatDissipation: 0.77,
  fuelCapacity: 400,
  cargoSpace: 20,
  outfitSpace: 120,
  weaponCapacity: 10,
  engineCapacity: 60,
  gunPorts: 0,
  turretMounts: 0,
  outfits: [],
  isValid: true,
} as Ship;

const emptyMass = 80 + 20 + 10 + 15 + 27 + 20 + 20; // 192 — base + fuel cell + battery + shield gen + thruster + steering + hyperdrive
const physics = makeShipPhysics(ship, 24.075, 552, emptyMass);

describe('ShipPhysics', () => {
  it('derives the reference formulas from the real data', () => {
    // max velocity = thrust / min(drag, mass)
    expect(physics.maxVelocity).toBeCloseTo(24.075 / 1.8, 3);
    // Acceleration = thrust / mass (units per step^2)
    expect(physics.acceleration).toBeCloseTo(24.075 / 192, 6);
    // Turn rate = turn / mass (degrees per step)
    expect(physics.turnRate).toBeCloseTo(552 / 192, 6);
    // Drag force = drag / mass, clamped to 1
    expect(physics.dragForce).toBeCloseTo(1.8 / 192, 6);
    expect(physics.accelerationMult).toBe(1);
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
    const reversePhysics = makeShipPhysics(ship, 0, 0, emptyMass, 20);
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

describe('canLand / canWarp', () => {
  it('canLand requires being within the planet radius and slow (< 1 u/step)', () => {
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

  it('canWarp requires the ship to be travelling at or below the jump speed', () => {
    const jumpSpeed = 0.2; // the Shuttle's hyperdrive jump speed
    const stopped = createFlightState(0, 0, 0);
    expect(canWarp(stopped, physics, jumpSpeed)).toBe(true);

    const fast = createFlightState(0, 0, 0);
    fast.vx = 20;
    fast.speed = 20;
    expect(canWarp(fast, physics, jumpSpeed)).toBe(false);

    const slow = createFlightState(0, 0, 0);
    slow.vx = 0.1;
    slow.speed = 0.1;
    expect(canWarp(slow, physics, jumpSpeed)).toBe(true);
  });
});

describe('flyTo (autopilot)', () => {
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

describe('stopCommand', () => {
  it('halts a coasting ship (and returns the stop command each step)', () => {
    const state = createFlightState(0, 0, 0);
    state.vx = 5;
    state.vy = 0;
    state.speed = 5;
    for (let i = 0; i < 400; i += 1) {
      const input = stopCommand(state, physics);
      stepFlight(state, input, physics);
      if (state.speed <= 0.001) break;
    }
    expect(state.speed).toBeLessThan(0.01);
  });
});
